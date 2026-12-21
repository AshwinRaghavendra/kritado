using System;
using System.Collections.Generic;
using System.IO;
using System.Reflection;
using System.Security.Cryptography;

namespace Kritado {
    internal static class PackagedWeb {
        private static readonly Dictionary<string,Tuple<int,string>> Files=ReadManifest();

        private static Dictionary<string,Tuple<int,string>> ReadManifest() {
            var files=new Dictionary<string,Tuple<int,string>>(StringComparer.Ordinal);
            using(var input=Assembly.GetExecutingAssembly().GetManifestResourceStream("kritado.web-assets"))
            using(var reader=new StreamReader(input)){
                string line;
                while((line=reader.ReadLine())!=null){
                    var fields=line.Split('\t');
                    files.Add("/"+fields[0],Tuple.Create(int.Parse(fields[1]),fields[2]));
                }
            }
            return files;
        }

        internal static Stream Open(string path,out string mime) {
            mime=null;
            Tuple<int,string> expected;
            if(!Files.TryGetValue(path,out expected))return null;
            var file=Path.Combine(Path.GetDirectoryName(typeof(PackagedWeb).Assembly.Location),"app",path.Substring(1));
            try{
                using(var stream=File.OpenRead(file))
                using(var reader=new BinaryReader(stream))
                using(var hash=SHA256.Create()){
                    if(stream.Length!=expected.Item1)return null;
                    var bytes=reader.ReadBytes(expected.Item1);
                    if(bytes.Length!=expected.Item1||Convert.ToBase64String(hash.ComputeHash(bytes))!=expected.Item2)return null;
                    switch(Path.GetExtension(file)){
                        case ".html": mime="text/html; charset=utf-8"; break;
                        case ".js": mime="text/javascript; charset=utf-8"; break;
                        case ".css": mime="text/css; charset=utf-8"; break;
                        case ".svg": mime="image/svg+xml"; break;
                        case ".ttf": mime="font/ttf"; break;
                        case ".otf": mime="font/otf"; break;
                        default: return null;
                    }
                    return new MemoryStream(bytes,false);
                }
            }catch(IOException){return null;}
            catch(UnauthorizedAccessException){return null;}
        }
    }
}
