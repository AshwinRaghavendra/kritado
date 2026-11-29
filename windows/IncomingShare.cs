using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Text;
using System.Threading.Tasks;
using Windows.ApplicationModel;
using Windows.ApplicationModel.Activation;
using Windows.ApplicationModel.DataTransfer;
using Windows.Storage;

namespace Kritado {
    internal static class IncomingShare {
        private static string Folder(string profile){return Path.Combine(profile,"incoming-shares");}
        private static string Receipt(string profile,string id){
            Guid guid;
            if(!Guid.TryParseExact(id,"D",out guid))throw new IOException("Invalid shared item.");
            return Path.Combine(Folder(profile),guid.ToString("D")+".share");
        }
        internal static bool StageActivation(string profile){
            ShareTargetActivatedEventArgs activation;
            try{activation=AppInstance.GetActivatedEventArgs() as ShareTargetActivatedEventArgs;}
            catch(Exception){return false;} // Portable builds have no package activation.
            if(activation==null)return false;
            var operation=activation.ShareOperation;
            try{
                operation.ReportStarted();
                Task.Run(()=>Stage(profile,operation.Data)).GetAwaiter().GetResult();
                operation.ReportCompleted();
            }catch(Exception error){operation.ReportError(error is IOException?error.Message:"Kritado could not read the shared content.");}
            return true;
        }
        internal static async Task Stage(string profile,DataPackageView data){
            var item=await Read(data);
            string folder=Folder(profile);
            Directory.CreateDirectory(folder);
            using(var guard=new FileStream(Path.Combine(folder,"queue.lock"),FileMode.OpenOrCreate,FileAccess.ReadWrite,FileShare.None)){
                if(Directory.GetFiles(folder,"*.share").Length>=16)throw new IOException("Open Kritado and finish or discard existing share drafts.");
                string final=Receipt(profile,Store.Read(item,"id")), temp=final+".part";
                try{
                    File.WriteAllText(temp,LocalProtection.Encrypt(Store.Json().Serialize(item)),Encoding.UTF8);
                    File.Move(temp,final);
                }finally{if(File.Exists(temp))File.Delete(temp);}
            }
        }
        private static async Task<Dictionary<string,object>> Read(DataPackageView data){
            string id=Guid.NewGuid().ToString("D");
            var item=new Dictionary<string,object>{{"event","sharedContent"},{"id",id},{"subject",data.Properties.Title??""}};
            if(data.Contains(StandardDataFormats.StorageItems)){
                var files=await data.GetStorageItemsAsync();
                var file=files.Count==1?files[0] as StorageFile:null;
                if(file==null)throw new IOException("Share one file at a time.");
                string ext=file.FileType.ToLowerInvariant(), type;
                switch(ext){
                    case ".ics":type="text/calendar";break;
                    case ".eml":type="message/rfc822";break;
                    case ".txt":case ".md":type="text/plain";break;
                    case ".jpg":case ".jpeg":type="image/jpeg";break;
                    case ".png":type="image/png";break;
                    case ".webp":type="image/webp";break;
                    case ".pdf":type="application/pdf";break;
                    default:throw new IOException("Share plain text, an email, an iCalendar file, a supported image, or a PDF.");
                }
                bool binary=type.StartsWith("image/")||type=="application/pdf";
                using(var input=await file.OpenStreamForReadAsync()){
                    if(input.Length<1||input.Length>(binary?Store.FileLimit:2097152))throw new IOException("The shared file is empty or too large.");
                    byte[] bytes=new byte[(int)input.Length];
                    int offset=0,n;
                    while(offset<bytes.Length&&(n=await input.ReadAsync(bytes,offset,bytes.Length-offset))>0)offset+=n;
                    if(offset!=bytes.Length)throw new IOException("The shared file changed while opening.");
                    if(binary){
                        bool valid=type=="image/jpeg"?bytes.Take(3).SequenceEqual(new byte[]{255,216,255}):
                            type=="image/png"?bytes.Take(8).SequenceEqual(new byte[]{137,80,78,71,13,10,26,10}):
                            type=="application/pdf"?Encoding.ASCII.GetString(bytes.Take(5).ToArray())=="%PDF-":
                            bytes.Length>=12&&Encoding.ASCII.GetString(bytes,0,4)=="RIFF"&&Encoding.ASCII.GetString(bytes,8,4)=="WEBP";
                        if(!valid)throw new IOException("The file contents do not match its type.");
                        item["file"]=new{id=id,name=file.Name,mime=type};item["content"]=Convert.ToBase64String(bytes);
                    }else{item["text"]=new UTF8Encoding(false,true).GetString(bytes);item["mime"]=type;}
                    item["subject"]=file.Name;
                }
            }else if(data.Contains(StandardDataFormats.Text))item["text"]=await data.GetTextAsync();
            else if(data.Contains(StandardDataFormats.WebLink))item["text"]=(await data.GetWebLinkAsync()).AbsoluteUri;
            else if(data.Contains(StandardDataFormats.Html)){item["text"]=HtmlFormatHelper.GetStaticFragment(await data.GetHtmlFormatAsync());item["mime"]="text/html";}
            else throw new IOException("The source did not supply readable content.");
            if(Store.Read(item,"text").Length>2097152)throw new IOException("The shared text exceeds 2 MB.");
            return item;
        }
        private static Dictionary<string,object> Load(string file){
            if(!File.Exists(file)||new FileInfo(file).Length>16*1024*1024)throw new IOException("The shared draft is unavailable.");
            return Store.Object(Store.Json().DeserializeObject(LocalProtection.Decrypt(File.ReadAllText(file))));
        }
        internal static IEnumerable<object> Pending(string profile){
            string folder=Folder(profile);if(!Directory.Exists(folder))yield break;
            foreach(var file in Directory.GetFiles(folder,"*.share").OrderBy(File.GetCreationTimeUtc).Take(16)){
                var row=Load(file);row.Remove("content");yield return row;
            }
        }
        internal static string Content(string profile,string id){return Store.Read(Load(Receipt(profile,id)),"content");}
        internal static void Discard(string profile,string id){File.Delete(Receipt(profile,id));}
    }
}
