using System.IO;

namespace Kritado {
    internal static class FileInput {
        // Check and consume the same opened file. Reject truncation and growth before exposing any bytes.
        internal static byte[] Read(Stream input,int maximum){
            long length=input.Length;
            if(length<0||length>maximum)throw new IOException("The file is larger than the supported limit.");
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
