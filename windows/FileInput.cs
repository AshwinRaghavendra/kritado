using System;
using System.IO;
using System.Text;

namespace Kritado {
    internal static class FileInput {
        private static byte[] Prefix(Stream input,int count){
            try{
                using(var reader=new BinaryReader(input,Encoding.UTF8,true))return reader.ReadBytes(count);
            }finally{input.Position=0;}
        }
        internal static bool IsStreamBackup(Stream input){
            string header=Encoding.ASCII.GetString(Prefix(input,8));
            return header=="KRITADO\x03"||header=="{\"v\":3,\"";
        }
        internal static object Stage(Store store,Stream input,string id,string name,string mime){
            var head=Prefix(input,192);
            string intro=Encoding.ASCII.GetString(head);
            bool supported=mime=="application/x-kritado-backup"?IsStreamBackup(input):
                mime=="application/pdf"?intro.StartsWith("%PDF-",StringComparison.Ordinal):
                mime=="audio/webm"?head.Length>=4&&head[0]==0x1a&&head[1]==0x45&&head[2]==0xdf&&head[3]==0xa3&&intro.Contains("webm"):
                mime=="text/plain"||ImageType(head)==mime;
            if(!supported)throw new IOException("Choose a supported file with a matching extension.");
            long byteLength=input.Length;
            store.StageStream(id,input);
            return new{id,name,mime,byteLength,staged=true};
        }
        internal static string ImageType(byte[] bytes){
            if(bytes.Length>=3&&bytes[0]==255&&bytes[1]==216&&bytes[2]==255)return "image/jpeg";
            if(bytes.Length>=8&&bytes[0]==137&&bytes[1]==80&&bytes[2]==78&&bytes[3]==71&&
               bytes[4]==13&&bytes[5]==10&&bytes[6]==26&&bytes[7]==10)return "image/png";
            if(bytes.Length>=12&&Encoding.ASCII.GetString(bytes,0,4)=="RIFF"&&Encoding.ASCII.GetString(bytes,8,4)=="WEBP")return "image/webp";
            return null;
        }
        // Check and consume the same opened file. Reject truncation and growth before exposing any bytes.
        internal static byte[] Read(Stream input,int maximum){
            long length=input.Length;
            if(length<0||length>maximum)throw new IOException(
                maximum>0 && maximum%(1024*1024)==0 ? "Choose a file up to "+(maximum/1024/1024)+" MiB." : "The file is larger than the supported limit.");
            var bytes=new byte[(int)length];
            int offset=0;
            while(offset<bytes.Length){
                int n=input.Read(bytes,offset,bytes.Length-offset);
                if(n==0)throw new IOException("The file changed while reading.");
                offset+=n;
            }
            if(input.ReadByte()!=-1)throw new IOException("The file changed while reading.");
            return bytes;
        }
    }
}
