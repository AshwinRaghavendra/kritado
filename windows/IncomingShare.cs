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
            if(!Guid.TryParseExact(id,"D",out guid)||guid.ToString("D")!=id)throw new IOException("Invalid shared item.");
            return Path.Combine(Folder(profile),guid.ToString("D")+".share");
        }
        internal static bool IsCopy(string ext){
            return string.Equals(ext,".kritadobook",StringComparison.OrdinalIgnoreCase)||string.Equals(ext,".kritadoentry",StringComparison.OrdinalIgnoreCase)||string.Equals(ext,".kritadolist",StringComparison.OrdinalIgnoreCase);
        }
        internal static void StageCopy(string profile,Stream input){
            var text=new UTF8Encoding(false,true).GetString(FileInput.Read(input,16*1024*1024));
            string folder=Folder(profile);
            Directory.CreateDirectory(folder);
            using(var guard=new FileStream(Path.Combine(folder,"queue.lock"),FileMode.OpenOrCreate,FileAccess.ReadWrite,FileShare.None)){
                foreach(var stale in Directory.GetFiles(folder,"*.copy.part"))File.Delete(stale);
                if(Directory.GetFiles(folder,"*.copy").Length>=2)throw new IOException("Finish reviewing your open shared copies.");
                string final=Path.Combine(folder,Guid.NewGuid().ToString("D")+".copy"),temp=final+".part";
                try{
                    File.WriteAllText(temp,LocalProtection.Encrypt(text),Encoding.ASCII);
                    File.Move(temp,final);
                }finally{if(File.Exists(temp))File.Delete(temp);}
            }
        }
        private static string CopyPath(string profile,string id){return Path.ChangeExtension(Receipt(profile,id),".copy");}
        internal static string ReadCopy(string profile,string id){
            using(var stream=File.OpenRead(CopyPath(profile,id))){
                return LocalProtection.Decrypt(Encoding.ASCII.GetString(FileInput.Read(stream,24*1024*1024)));
            }
        }
        internal static void DiscardCopy(string profile,string id){File.Delete(CopyPath(profile,id));}
        internal static bool StageActivation(string profile){
            IActivatedEventArgs args;
            try{args=AppInstance.GetActivatedEventArgs();}
            catch(Exception){return false;} // Portable builds have no package activation.
            var opened=args as FileActivatedEventArgs;
            if(opened!=null){
                var file=opened.Files.Count==1?opened.Files[0] as StorageFile:null;
                if(file==null||!IsCopy(file.FileType))return false;
                Task.Run(async()=>{using(var stream=await file.OpenStreamForReadAsync())StageCopy(profile,stream);}).GetAwaiter().GetResult();
                return true;
            }
            var activation=args as ShareTargetActivatedEventArgs;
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
            StorageFile shared=null;
            if(data.Contains(StandardDataFormats.StorageItems)){
                var files=await data.GetStorageItemsAsync();
                shared=files.Count==1?files[0] as StorageFile:null;
                if(shared==null)throw new IOException("Share one file at a time.");
                if(IsCopy(shared.FileType)){
                    using(var stream=await shared.OpenStreamForReadAsync())StageCopy(profile,stream);
                    return;
                }
            }
            string folder=Folder(profile);
            Directory.CreateDirectory(folder);
            // Hold the slot until atomic publication. A busy or full queue must not stage any parts.
            using(var guard=new FileStream(Path.Combine(folder,"queue.lock"),FileMode.OpenOrCreate,FileAccess.ReadWrite,FileShare.None)){
                if(Directory.GetFiles(folder,"*.share").Length>=16)throw new IOException("Open Kritado and finish or discard existing share drafts.");
                string id=Guid.NewGuid().ToString("D"),final=Receipt(profile,id),temp=final+".part";
                Store store=null;
                bool staged=false;
                try{
                    var item=await Read(data,shared,id,(stream,name,type)=>{
                        store=new Store(Path.Combine(profile,"kritado.sqlite3"));
                        var file=FileInput.Stage(store,stream,id,name,type);
                        staged=true;
                        return file;
                    });
                    File.WriteAllText(temp,LocalProtection.Encrypt(Store.Json().Serialize(item)),Encoding.UTF8);
                    File.Move(temp,final);
                    staged=false;
                }finally{
                    try{if(staged)store.ReleaseStagedFile(id);}
                    finally{
                        if(store!=null)store.Dispose();
                        if(File.Exists(temp))File.Delete(temp);
                    }
                }
            }
        }
        private static async Task<Dictionary<string,object>> Read(DataPackageView data,StorageFile file,string id,Func<Stream,string,string,object> stage){
            string subject=data.Properties.Title??"";
            var item=new Dictionary<string,object>{{"event","sharedContent"},{"id",id},{"subject",subject.Substring(0,Math.Min(500,subject.Length))}};
            if(file!=null){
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
                    if(binary&&input.Length>Store.FileLimit){
                        item["file"]=stage(input,file.Name,type);
                        item["subject"]=file.Name;
                        return item;
                    }
                    byte[] bytes=FileInput.Read(input,binary?Store.FileLimit:2097152);
                    if(bytes.Length==0)throw new IOException("The shared file is empty.");
                    if(binary){
                        bool valid=type=="application/pdf"?Encoding.ASCII.GetString(bytes.Take(5).ToArray())=="%PDF-":FileInput.ImageType(bytes)==type;
                        if(!valid)throw new IOException("The file contents do not match its type.");
                        item["file"]=new{id=id,name=file.Name,mime=type};item["content"]=Convert.ToBase64String(bytes);
                    }else{item["text"]=new UTF8Encoding(false,true).GetString(bytes);item["mime"]=type;}
                    item["subject"]=file.Name;
                }
            }else if(data.Contains(StandardDataFormats.Text))item["text"]=await data.GetTextAsync();
            else if(data.Contains(StandardDataFormats.WebLink))item["text"]=(await data.GetWebLinkAsync()).AbsoluteUri;
            else if(data.Contains(StandardDataFormats.Html)){
                string html=await data.GetHtmlFormatAsync();
                if(html.Length>2097152)throw new IOException("The shared HTML exceeds 2 MB.");
                item["text"]=HtmlFormatHelper.GetStaticFragment(html);item["mime"]="text/html";
            }
            else throw new IOException("The source did not supply readable content.");
            if(Store.Read(item,"text").Length>2097152)throw new IOException("The shared text exceeds 2 MB.");
            return item;
        }
        private static Dictionary<string,object> Load(string file,string id){
            using(var input=new FileStream(file,FileMode.Open,FileAccess.Read,FileShare.Read)){
                byte[] bytes=FileInput.Read(input,16*1024*1024);
                // Queues created by earlier builds contain a UTF-8 preamble.
                int start=bytes.Length>=3&&bytes[0]==0xef&&bytes[1]==0xbb&&bytes[2]==0xbf?3:0;
                string encoded=Encoding.UTF8.GetString(bytes,start,bytes.Length-start);
                if(String.IsNullOrWhiteSpace(encoded))throw new InvalidDataException("Empty share receipt.");
                var row=Store.Object(Store.Json().DeserializeObject(LocalProtection.Decrypt(encoded)));
                if(Store.Read(row,"event")!="sharedContent"||Store.Read(row,"id")!=id||
                    row.ContainsKey("file")&&Store.Read(Store.Object(row["file"]),"id")!=id)
                    throw new InvalidDataException("Invalid share receipt.");
                return row;
            }
        }
        internal static Dictionary<string,object> Recover(string profile,string id){
            string file=Receipt(profile,id);
            try{
                var row=Load(file,id);
                row.Remove("content");
                return row;
            }catch(FileNotFoundException){return null;}
            catch(DirectoryNotFoundException){return null;}
            catch(Exception error){
                // Access and DPAPI errors can be temporary. Only malformed metadata or
                // encoding is safe to offer for explicit discard.
                bool damaged=error is InvalidDataException||error is ArgumentException||
                    error is InvalidOperationException||error.InnerException is FormatException;
                if(!damaged&&!(error is IOException||error is UnauthorizedAccessException))throw;
                return new Dictionary<string,object>{{"event","shareError"},{"id",id},{"locked",!damaged},
                    {"message",damaged?"Could not recover this shared item.":"The shared item is unavailable. Unlock Windows and retry."}};
            }
        }
        internal static void DiscardUnreadable(string profile,string id,Store store){
            string file=Receipt(profile,id);
            using(var guard=new FileStream(Path.Combine(Folder(profile),"queue.lock"),FileMode.OpenOrCreate,FileAccess.ReadWrite,FileShare.None)){
                var row=Recover(profile,id);
                if(row==null)return;
                if(Store.Read(row,"event")!="shareError"||Store.Flag(row,"locked"))
                    throw new IOException("Retry the shared item before discarding it.");
                if((store.ReadDrafts(expire:false)??"").Contains(id))
                    throw new IOException("Review the saved draft before discarding this item.");
                File.Delete(file);
                store.ReleaseStagedFile(id);
            }
        }
        internal static IEnumerable<object> Pending(string profile){
            string folder=Folder(profile);if(!Directory.Exists(folder))yield break;
            foreach(var path in Directory.GetFiles(folder,"*.copy").OrderBy(File.GetCreationTimeUtc).Take(2))
                yield return new{@event="sharedCopy",id=Path.GetFileNameWithoutExtension(path)};
            foreach(var file in Directory.GetFiles(folder,"*.share").OrderBy(File.GetCreationTimeUtc).Take(16)){
                string id=Path.GetFileNameWithoutExtension(file);
                Guid guid;
                if(!Guid.TryParseExact(id,"D",out guid)||guid.ToString("D")!=id){
                    yield return new{@event="shareError",locked=true,message="An unrecognized shared item was kept for recovery."};
                    continue;
                }
                var row=Recover(profile,id);
                if(row!=null)yield return row;
            }
        }
        internal static string Content(string profile,string id){return Store.Read(Load(Receipt(profile,id),id),"content");}
        internal static void Discard(string profile,string id){File.Delete(Receipt(profile,id));}
    }
}
