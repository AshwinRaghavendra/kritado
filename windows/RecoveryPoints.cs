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
        private const int Limit=48*1024*1024;
        private static readonly Regex Key=new Regex(@"\A[0-9]{13}-[a-f0-9]{64}\z",RegexOptions.CultureInvariant);
        private static readonly byte[] Context=Encoding.UTF8.GetBytes("Kritado local recovery point v1");
        private static string Hash(byte[] bytes){
            using(var sha=SHA256.Create())return BitConverter.ToString(sha.ComputeHash(bytes)).Replace("-","").ToLowerInvariant();
        }
        private static byte[] Read(string path,string id){
            var file=new FileInfo(path);
            if(!file.Exists||file.Length>Limit+65536)throw new IOException("The recovery point is missing or too large.");
            byte[] bytes=ProtectedData.Unprotect(File.ReadAllBytes(path),Context,DataProtectionScope.CurrentUser);
            if(bytes.Length>Limit||Hash(bytes)!=id.Substring(14))throw new IOException("The recovery point failed verification.");
            return bytes;
        }
        private static void Trim(string folder,List<string> ids){
            var hashes=new HashSet<string>();
            for(int i=0;i<ids.Count;){
                string id=ids[i];
                if(hashes.Count<3&&hashes.Add(id.Substring(14))){i++;continue;}
                File.Delete(Path.Combine(folder,id+".point"));ids.RemoveAt(i);
            }
        }
        internal static object Run(string profile,Dictionary<string,object> data){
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
            if(action=="read"&&Key.IsMatch(id))return Encoding.UTF8.GetString(Read(Path.Combine(folder,id+".point"),id));
            if(action!="save")throw new ArgumentException("Unknown recovery operation.");
            byte[] bytes=Encoding.UTF8.GetBytes(Store.Read(data,"text"));
            if(bytes.Length==0||bytes.Length>Limit)throw new ArgumentException("Invalid recovery point size.");
            string hash=Hash(bytes);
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
            string stage=Path.Combine(folder,"pending.tmp");
            try{
                byte[] sealedBytes=ProtectedData.Protect(bytes,Context,DataProtectionScope.CurrentUser);
                using(var stream=new FileStream(stage,FileMode.Create,FileAccess.Write,FileShare.None)){
                    stream.Write(sealedBytes,0,sealedBytes.Length);stream.Flush(true);
                }
                Read(stage,id);
                File.Move(stage,Path.Combine(folder,id+".point"));
            }finally{if(File.Exists(stage))File.Delete(stage);}
            ids.Insert(0,id);Trim(folder,ids);
            return id;
        }
    }
}
