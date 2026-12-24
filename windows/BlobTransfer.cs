using System;
using System.IO;
using System.IO.Compression;
using System.Collections;
using System.Collections.Generic;
using System.Linq;
using System.Net;
using System.Text;
using System.Text.RegularExpressions;
using System.Security.Cryptography;
using Windows.Security.Cryptography;
using Windows.Security.Cryptography.Core;
using IBuffer = Windows.Storage.Streams.IBuffer;

namespace Kritado {
    // Only encrypted K4 bytes enter a temporary file. No path supplied by the
    // web view is ever opened. DeleteOnClose also covers process termination.
    internal sealed class BlobTransfer {
        private static readonly Dictionary<string,BlobTransfer> live=new Dictionary<string,BlobTransfer>();
        private readonly FileStream stream;
        private readonly string uploadName;
        private const int Limit=4194304;
        private BlobTransfer(string upload){
            uploadName=upload;
            stream=new FileStream(Path.Combine(Path.GetTempPath(),Path.GetRandomFileName()),FileMode.CreateNew,
                FileAccess.ReadWrite,FileShare.None,32768,FileOptions.DeleteOnClose);
        }
        internal static string Create(string name,Action<Stream> write){
            var file=new BlobTransfer(name);
            try{
                write(file.stream);
                file.stream.Flush();
                file.stream.Position=0;
                if(file.stream.Length>Limit||file.stream.ReadByte()!=75||file.stream.ReadByte()!=52||file.stream.ReadByte()!=46)
                    throw new InvalidDataException("Invalid sync file.");
                string id="stream:"+Guid.NewGuid().ToString();
                lock(live){
                    if(live.Count>=48)throw new IOException("Too many pending file transfers.");
                    live.Add(id,file);
                }
                return id;
            }catch{file.stream.Dispose();throw;}
        }
        internal static string Receive(Stream input){
            return Create(null,output=>{
                byte[] buffer=new byte[32768];int n;
                while((n=input.Read(buffer,0,buffer.Length))!=0){
                    if(output.Length+n>Limit)throw new InvalidDataException("Sync file too large.");
                    output.Write(buffer,0,n);
                }
            });
        }
        internal static void Drop(string id){
            BlobTransfer file;
            lock(live){
                if(!live.TryGetValue(id,out file))return;
                live.Remove(id);
            }
            lock(file)file.stream.Dispose();
        }
        private static BlobTransfer Find(string id){
            BlobTransfer file;
            lock(live)if(!live.TryGetValue(id,out file))throw new IOException("The temporary sync file expired.");
            return file;
        }
        internal static T Read<T>(string id,Func<Stream,T> read){
            var file=Find(id);
            lock(file){file.stream.Position=0;return read(file.stream);}
        }
        internal static void Upload(HttpWebRequest request,string id,string name,byte[] head=null,byte[] tail=null){
            var file=Find(id);
            if(file.uploadName==null||!name.EndsWith(file.uploadName,StringComparison.Ordinal))
                throw new InvalidDataException("Unexpected sync filename.");
            request.AllowWriteStreamBuffering=false;
            lock(file){
                file.stream.Position=0;
                request.ContentLength=file.stream.Length+(head==null?0:head.Length)+(tail==null?0:tail.Length);
                using(var output=request.GetRequestStream()){
                    if(head!=null)output.Write(head,0,head.Length);
                    file.stream.CopyTo(output,32768);
                    if(tail!=null)output.Write(tail,0,tail.Length);
                }
            }
        }
    }

    internal sealed partial class Store {
        private static byte[] FromBuffer(IBuffer buffer){
            byte[] result;
            CryptographicBuffer.CopyToByteArray(buffer,out result);
            return result;
        }
        private static IBuffer AsBuffer(byte[] bytes){return CryptographicBuffer.CreateFromByteArray(bytes);}
        private static CryptographicKey TransferKey(Dictionary<string,object> request,out string workspace){
            workspace=Read(request,"workspace");
            byte[] bytes=Convert.FromBase64String(Read(request,"key"));
            if(bytes.Length!=32||!Regex.IsMatch(workspace,@"\A"+DriveFileBody.Uuid+@"\z"))
                throw new ArgumentException("Invalid sync session.");
            return SymmetricKeyAlgorithmProvider.OpenAlgorithm(SymmetricAlgorithmNames.AesGcm).CreateSymmetricKey(AsBuffer(bytes));
        }
        private static IBuffer Associated(string workspace,string digest){
            return AsBuffer(Encoding.ASCII.GetBytes("Kritado 4/"+workspace+"/file3-"+digest+".bin"));
        }
        private static byte[] ReadExactly(Stream stream,int count){
            byte[] bytes=new byte[count];
            for(int offset=0;offset<count;){
                int n=stream.Read(bytes,offset,count-offset);
                if(n<=0)throw new EndOfStreamException("Incomplete sync file.");
                offset+=n;
            }
            return bytes;
        }
        private byte[] TransferBytes(Dictionary<string,object> frame,bool draft){
            using(var file=OpenAttachment(Read(frame,"id"),draft)){
                long pos=checked(PartIndex(frame)*PartBytes);
                if(pos>=file.Length)throw new EndOfStreamException();
                file.Position=pos;
                return ReadExactly(file,(int)Math.Min(PartBytes,file.Length-pos));
            }
        }
        internal object SyncFileInfo(Dictionary<string,object> data){
            bool draft=Flag(data,"draft");
            if(draft){
                lock(mutex)if(Query("SELECT 1 FROM attachment_files WHERE token=? AND owner IS NULL AND bytes>?",
                    DraftFileId(Read(data,"id")),DecimalText(checked(PartIndex(data)*PartBytes))).Count==0)return null;
            }
            // A saved block already has a digest. Recheck it when opening
            // the original for packing, without decrypting every part twice.
            if(!draft){
                lock(mutex){
                    var rows=Query("SELECT digest,bytes FROM attachment_blocks JOIN attachment_files USING(token) WHERE owner=? AND part=?",
                        Id(Read(data,"id")),DecimalText(PartIndex(data)));
                    if(rows.Count==1){
                        long remaining=Int64.Parse(rows[0][1])-checked(PartIndex(data)*PartBytes);
                        if(remaining<=0)throw new InvalidDataException();
                        return new {digest=rows[0][0],length=(int)Math.Min(PartBytes,remaining)};
                    }
                }
            }
            byte[] bytes=TransferBytes(data,draft);
            return new {digest=Fingerprint(bytes),length=bytes.Length};
        }
        private static byte[] EncodeFrame(byte[] raw){
            using(var packed=new MemoryStream()){
                if(raw.Length>=4096){
                    packed.WriteByte(1);
                    using(var gzip=new GZipStream(packed,CompressionLevel.Fastest,true))gzip.Write(raw,0,raw.Length);
                    if(packed.Length<=raw.Length*0.9)return packed.ToArray();
                }
            }
            var frame=new byte[raw.Length+1];Buffer.BlockCopy(raw,0,frame,1,raw.Length);return frame;
        }
        private static byte[] DecodeFrame(byte[] frame){
            if(frame.Length<2||frame.Length>PartBytes+1)throw new InvalidDataException();
            if(frame[0]==0){byte[] raw=new byte[frame.Length-1];Buffer.BlockCopy(frame,1,raw,0,raw.Length);return raw;}
            if(frame[0]!=1)throw new InvalidDataException();
            using(var gzip=new GZipStream(new MemoryStream(frame,1,frame.Length-1,false),CompressionMode.Decompress))
            using(var raw=new MemoryStream()){
                int n;var buffer=new byte[16384];
                while((n=gzip.Read(buffer,0,buffer.Length))>0){
                    if(raw.Length+n>PartBytes)throw new InvalidDataException();
                    raw.Write(buffer,0,n);
                }
                if(raw.Length==0)throw new InvalidDataException();
                return raw.ToArray();
            }
        }
        private static string PhysicalName(string workspace,string[] keys){
            if(keys.Length<1||keys.Length>256||keys.Any(k=>!IsDigest(k))||keys.Distinct().Count()!=keys.Length)
                throw new InvalidDataException("Invalid attachment index.");
            string digest=keys.Length==1?keys[0]:Fingerprint(Encoding.ASCII.GetBytes("Kritado group 7\n"+String.Join("\n",keys)));
            return "p-"+workspace+"-"+digest+".kblob";
        }
        internal object SyncBlobPack(Dictionary<string,object> request){
            string workspace;
            var key=TransferKey(request,out workspace);
            var parts=((IList)request["frames"]).Cast<object>().Select(Object).ToArray();
            var keys=parts.Select(p=>Read(p,"digest")).ToArray();
            string body=BlobTransfer.Create(PhysicalName(workspace,keys),file=>{
                file.WriteByte(75);file.WriteByte(52);file.WriteByte(46);
                foreach(var part in parts){
                    var raw=TransferBytes(part,false);
                    string digest=Read(part,"digest");
                    if(raw.Length!=Number(part,"length")||Fingerprint(raw)!=digest)throw new IOException("The file changed. Retry sync.");
                    var nonce=CryptographicBuffer.GenerateRandom(12);
                    var box=CryptographicEngine.EncryptAndAuthenticate(key,AsBuffer(EncodeFrame(raw)),nonce,Associated(workspace,digest));
                    var n=checked(12+(int)box.EncryptedData.Length+(int)box.AuthenticationTag.Length);
                    if(n>PartBytes+29||file.Length+4+n>4194304)throw new InvalidDataException();
                    var header=BitConverter.GetBytes(IPAddress.HostToNetworkOrder(n|Int32.MinValue));
                    file.Write(header,0,4);
                    foreach(var bytes in new[]{FromBuffer(nonce),FromBuffer(box.EncryptedData),FromBuffer(box.AuthenticationTag)})
                        file.Write(bytes,0,bytes.Length);
                }
            });
            try{
                return BlobTransfer.Read(body,file=>{
                    using(var hash=SHA256.Create())return new {body,size=file.Length,sha256Checksum=BitConverter.ToString(hash.ComputeHash(file)).Replace("-","").ToLowerInvariant()};
                });
            }catch{BlobTransfer.Drop(body);throw;}
        }
        internal object SyncBlobRead(Dictionary<string,object> request){
            string workspace;
            var key=TransferKey(request,out workspace);
            var keys=((IList)request["keys"]).Cast<string>().ToArray();
            PhysicalName(workspace,keys);
            var wanted=Read(request,"digest");
            bool verify=!request.ContainsKey("digest");
            return BlobTransfer.Read<object>(Read(request,"body"),file=>{
                file.Position=3;
                byte[] selected=null;
                foreach(string digest in keys){
                    int header=IPAddress.NetworkToHostOrder(BitConverter.ToInt32(ReadExactly(file,4),0)),n=header&Int32.MaxValue;
                    if(header>=0||n<30||n>PartBytes+29||n>file.Length-file.Position)throw new InvalidDataException();
                    if(!verify&&digest!=wanted){file.Position+=n;continue;}
                    var nonce=AsBuffer(ReadExactly(file,12));
                    var data=AsBuffer(ReadExactly(file,n-28));
                    var tag=AsBuffer(ReadExactly(file,16));
                    var raw=DecodeFrame(FromBuffer(CryptographicEngine.DecryptAndAuthenticate(key,data,nonce,tag,Associated(workspace,digest))));
                    if(Fingerprint(raw)!=digest)throw new InvalidDataException("Attachment failed verification.");
                    if(!verify)selected=raw;
                }
                if(file.Position!=file.Length)throw new InvalidDataException();
                if(verify)return true;
                double length=Number(request,"length");
                if(selected==null||selected.Length>length||selected.Length<length-2)throw new InvalidDataException();
                AppendPart(Read(request,"id"),PartIndex(request),selected);
                return new {length=selected.Length};
            });
        }
        internal bool SyncFileCheck(Dictionary<string,object> request){
            using(var file=OpenAttachment(Read(request,"id"),true)){
                if(file.Length<=0||file.Length!=Number(request,"byteLength"))return false;
                string mime=Read(request,"mime");
                if(mime=="text/plain"){
                    using(var reader=new StreamReader(file,new UTF8Encoding(false,true),false,16384)){
                        var chars=new char[8192];int n;
                        while((n=reader.Read(chars,0,chars.Length))>0)
                            for(int i=0;i<n;i++)if(chars[i]<9||chars[i]>13&&chars[i]<32||chars[i]==127)return false;
                    }
                    return true;
                }
                byte[] h=ReadExactly(file,(int)Math.Min(196608,file.Length));
                var signature=Encoding.GetEncoding(28591).GetString(h,0,Math.Min(192,h.Length));
                if(mime=="application/pdf"){
                    file.Position=Math.Max(0,file.Length-1536);
                    return Regex.IsMatch(signature,@"^%PDF-(?:1\.[0-9]|2\.0)")&&
                        Encoding.ASCII.GetString(ReadExactly(file,(int)(file.Length-file.Position))).Contains("%%EOF");
                }
                if(mime=="audio/webm")return signature.StartsWith("\u001aE\u00df\u00a3",StringComparison.Ordinal)&&signature.Contains("webm");
                if(h.Length<24)return false;
                int width=0,height=0;
                Func<int,int> be=i=>256*h[i]+h[i+1];
                Func<int,int> le=i=>h[i]+256*h[i+1];
                if(mime=="image/png"&&signature.StartsWith("\u0089PNG\r\n\u001a\n",StringComparison.Ordinal)&&signature.Substring(12,4)=="IHDR"){
                    width=IPAddress.NetworkToHostOrder(BitConverter.ToInt32(h,16));height=IPAddress.NetworkToHostOrder(BitConverter.ToInt32(h,20));
                }else if(mime=="image/jpeg"&&h[0]==255&&h[1]==216){
                    for(int i=2;i+9<h.Length;){
                        if(h[i++]!=255)break;
                        while(i<h.Length&&h[i]==255)i++;
                        if(i+8>=h.Length)break;
                        int tag=h[i++],n=be(i);
                        if(tag==218||tag==217||n<2)break;
                        if(tag>=192&&tag<=207&&tag!=196&&tag!=200&&tag!=204&&n>=8){
                            width=be(i+5);height=be(i+3);break;
                        }
                        i+=n;
                    }
                }else if(mime=="image/webp"&&signature.StartsWith("RIFF",StringComparison.Ordinal)&&signature.Substring(8,4)=="WEBP"){
                    string type=signature.Substring(12,4);
                    if(type=="VP8X"&&h.Length>=30){width=1+le(24)+65536*h[26];height=1+le(27)+65536*h[29];}
                    if(type=="VP8L"&&h.Length>=25&&h[20]==47){width=(le(21)&16383)+1;height=(((le(22)+65536*h[24])>>6)&16383)+1;}
                    if(type=="VP8 "&&h.Length>=30&&h[23]==157&&h[24]==1&&h[25]==42){width=le(26)&16383;height=le(28)&16383;}
                }
                return width>0&&height>0&&width<=8192&&height<=8192&&width*height<=30000000;
            }
        }
    }
}
