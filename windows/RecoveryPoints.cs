using System;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using System.Linq;
using System.Security.Cryptography;
using System.Text;
using System.Text.RegularExpressions;

namespace Kritado {
    internal static class RecoveryPoints {
        private const int Limit=Store.BackupLimit;
        private static readonly Regex Key=new Regex(@"\A[0-9]{13}-[a-f0-9]{64}\z",RegexOptions.CultureInvariant);
        private static readonly byte[] Context=Encoding.UTF8.GetBytes("Kritado local recovery point v1");
        private const int Framed=0x3250524B; // KRP2
        private static string Hex(byte[] digest){
            return BitConverter.ToString(digest).Replace("-","").ToLowerInvariant();
        }
        private static byte[] FrameContext(Guid archive,long length,long index){
            return Encoding.ASCII.GetBytes(String.Format(CultureInfo.InvariantCulture,"Kritado recovery 2/{0}/{1}/{2}",archive,length,index));
        }
        private static string Write(FileStream output,Store store,Dictionary<string,object> data){
            using(var sha=SHA256.Create()){
                string token=Store.Read(data,"assetId");
                if(token==""){
                    var bytes=Encoding.UTF8.GetBytes(Store.Read(data,"text"));
                    if(bytes.Length==0||bytes.Length>Limit)throw new ArgumentException("Invalid recovery point size.");
                    var sealedBytes=ProtectedData.Protect(bytes,Context,DataProtectionScope.CurrentUser);
                    output.Write(sealedBytes,0,sealedBytes.Length);
                    return Hex(sha.ComputeHash(bytes));
                }
                using(var input=store.OpenAttachment(token,true))
                using(var writer=new BinaryWriter(output,Encoding.UTF8,true)){
                    var archive=Guid.NewGuid();
                    writer.Write(Framed);writer.Write(archive.ToByteArray());writer.Write(input.Length);
                    byte[] part=new byte[Store.PartBytes];
                    for(long index=0;input.Position<input.Length;index++){
                        long left=input.Length-input.Position;
                        if(left<part.Length)part=new byte[(int)left];
                        if(input.Read(part,0,part.Length)!=part.Length)throw new IOException("The recovery source is incomplete.");
                        sha.TransformBlock(part,0,part.Length,null,0);
                        var frame=ProtectedData.Protect(part,FrameContext(archive,input.Length,index),DataProtectionScope.CurrentUser);
                        writer.Write(frame.Length);writer.Write(frame);
                    }
                    sha.TransformFinalBlock(new byte[0],0,0);
                    return Hex(sha.Hash);
                }
            }
        }
        // With no destination, verify before rotating older points without staging another copy.
        private static object Read(string path,string id,Store destination=null){
            using(var input=File.OpenRead(path))
            using(var reader=new BinaryReader(input))
            using(var sha=SHA256.Create()){
                const string invalid="The recovery point failed verification.";
                string hash=id.Substring(14);
                if(reader.ReadInt32()!=Framed){
                    input.Position=0;
                    var bytes=ProtectedData.Unprotect(FileInput.Read(input,Limit+65536),Context,DataProtectionScope.CurrentUser);
                    if(bytes.Length>Limit||Hex(sha.ComputeHash(bytes))!=hash)throw new IOException(invalid);
                    return destination==null?null:Encoding.UTF8.GetString(bytes);
                }
                if(input.Length<28)throw new IOException(invalid);
                var archive=new Guid(reader.ReadBytes(16));
                long size=reader.ReadInt64();
                if(size<=0||size>input.Length)throw new IOException(invalid);
                string token=Guid.NewGuid().ToString("D");
                try{
                    for(long index=0,left=size;left>0;index++,left-=Store.PartBytes){
                        int count=reader.ReadInt32();
                        if(count<=0||count>Store.PartBytes+65536||count>input.Length-input.Position)throw new IOException(invalid);
                        var part=ProtectedData.Unprotect(reader.ReadBytes(count),FrameContext(archive,size,index),DataProtectionScope.CurrentUser);
                        if(part.Length!=Math.Min(left,Store.PartBytes))throw new IOException(invalid);
                        sha.TransformBlock(part,0,part.Length,null,0);
                        if(destination!=null)destination.AppendPart(token,index,part);
                    }
                    sha.TransformFinalBlock(new byte[0],0,0);
                    if(input.Position!=input.Length||Hex(sha.Hash)!=hash)throw new IOException(invalid);
                    return new{id=token,staged=true,byteLength=size};
                }catch{
                    if(destination!=null)destination.RemoveDraftFile(token);
                    throw;
                }
            }
        }
        private static void Trim(string folder,List<string> ids){
            var hashes=new HashSet<string>();
            for(int i=0;i<ids.Count;){
                string id=ids[i];
                if(hashes.Count<3&&hashes.Add(id.Substring(14))){i++;continue;}
                File.Delete(Path.Combine(folder,id+".point"));ids.RemoveAt(i);
            }
        }
        internal static object Run(Store store,string profile,Dictionary<string,object> data){
            string folder=Path.Combine(profile,"recovery"),action=Store.Read(data,"action"),id=Store.Read(data,"id");
            Directory.CreateDirectory(folder);
            var ids=Directory.EnumerateFiles(folder,"*.point").Select(Path.GetFileNameWithoutExtension)
                .Where(name=>Key.IsMatch(name)).OrderByDescending(name=>name,StringComparer.Ordinal).ToList();
            if(action=="list"||action=="erase")File.Delete(Path.Combine(folder,"pending.tmp"));
            if(action=="list"){
                if(ids.Count>3){
                    bool verified=true;
                    try{Read(Path.Combine(folder,ids[0]+".point"),ids[0]);}catch(IOException){verified=false;}catch(CryptographicException){verified=false;}
                    if(verified)Trim(folder,ids);
                }
                return ids;
            }
            if(action=="erase"){
                if(String.Join("|",ids)!=Store.Read(data,"expected"))throw new IOException("Recovery points changed. Review them again.");
                foreach(var old in ids.AsEnumerable().Reverse())File.Delete(Path.Combine(folder,old+".point"));
                return true;
            }
            if(action=="read"&&Key.IsMatch(id))return Read(Path.Combine(folder,id+".point"),id,store);
            if(action!="save")throw new ArgumentException("Unknown recovery operation.");
            string stage=Path.Combine(folder,"pending.tmp");
            try{
                string hash;
                using(var stream=new FileStream(stage,FileMode.Create,FileAccess.Write,FileShare.None)){
                    hash=Write(stream,store,data);
                    stream.Flush(true);
                }
                long clock=DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();
                if(ids.Count!=0){
                    var latest=ids[0];
                    if(latest.Substring(14)==hash){
                        try{Read(Path.Combine(folder,latest+".point"),latest);Trim(folder,ids);return latest;}
                        catch(IOException){}catch(CryptographicException){}
                    }
                    clock=Math.Max(clock,Int64.Parse(latest.Substring(0,13),CultureInfo.InvariantCulture)+1);
                }
                id=clock.ToString("D13",CultureInfo.InvariantCulture)+"-"+hash;
                Read(stage,id);
                File.Move(stage,Path.Combine(folder,id+".point"));
            }finally{if(File.Exists(stage))File.Delete(stage);}
            ids.Insert(0,id);Trim(folder,ids);
            return id;
        }
    }
}
