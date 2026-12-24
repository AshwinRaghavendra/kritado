using System;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using System.Security.Cryptography;
using System.Text;

namespace Kritado {
    internal sealed partial class Store {
        internal const int PartBytes=384*1024;

        // Drafts and older originals keep their existing token-bound protection.
        // Only saved files use shared, immutable, independently verified blocks.
        private readonly string blockFolder;
        private readonly HashSet<string> changedBlocks=new HashSet<string>(StringComparer.Ordinal);
        private string pendingCleanup;
        private void InitializeFileParts(){
            Execute("CREATE TABLE IF NOT EXISTS attachment_files(token TEXT PRIMARY KEY,owner TEXT UNIQUE,bytes INTEGER NOT NULL,touched INTEGER NOT NULL)");
            Execute("CREATE TABLE IF NOT EXISTS attachment_parts(token TEXT,part INTEGER,content TEXT NOT NULL,PRIMARY KEY(token,part))");
            Execute("CREATE TRIGGER IF NOT EXISTS forget_attachment AFTER DELETE ON attachment_files BEGIN DELETE FROM attachment_parts WHERE token=OLD.token; END");
            Execute("CREATE TABLE IF NOT EXISTS attachment_blocks(token TEXT NOT NULL,part INTEGER NOT NULL,digest TEXT NOT NULL,PRIMARY KEY(token,part))");
            Execute("CREATE INDEX IF NOT EXISTS attachment_digest ON attachment_blocks(digest)");
            Execute("CREATE TRIGGER IF NOT EXISTS forget_blocks AFTER DELETE ON attachment_files BEGIN DELETE FROM attachment_blocks WHERE token=OLD.token; END");
        }

        private static string Fingerprint(byte[] bytes){
            using(var sha=SHA256.Create())return BitConverter.ToString(sha.ComputeHash(bytes)).Replace("-","").ToLowerInvariant();
        }
        private static bool IsDigest(string value){
            if(value==null||value.Length!=64)return false;
            foreach(char c in value)if(!(c>='0'&&c<='9'||c>='a'&&c<='f'))return false;
            return true;
        }
        private string BlockPath(string digest){
            if(!IsDigest(digest))throw new IOException("Invalid attachment block reference.");
            if((File.GetAttributes(blockFolder)&FileAttributes.ReparsePoint)!=0)throw new IOException("The attachment folder is unavailable.");
            return Path.Combine(blockFolder,digest+".block");
        }
        private static byte[] BlockContext(string digest){
            return Encoding.ASCII.GetBytes("Kritado attachment block 1/"+digest);
        }
        private static byte[] ReadBlockAt(string path,string digest){
            if((File.GetAttributes(path)&FileAttributes.ReparsePoint)!=0)throw new IOException("Invalid attachment file.");
            try{
                byte[] stored;
                using(var input=File.OpenRead(path))stored=FileInput.Read(input,PartBytes+65536);
                byte[] bytes=ProtectedData.Unprotect(stored,BlockContext(digest),DataProtectionScope.CurrentUser);
                if(bytes.Length==0||bytes.Length>PartBytes||Fingerprint(bytes)!=digest)throw new IOException("A saved attachment failed verification.");
                return bytes;
            }catch(CryptographicException error){throw new IOException("Could not verify this file on this device.",error);}
        }
        private byte[] ReadBlock(string digest){return ReadBlockAt(BlockPath(digest),digest);}
        private void SaveBlock(string token,long index,byte[] bytes){
            string hash=Fingerprint(bytes);
            Directory.CreateDirectory(blockFolder);
            string target=BlockPath(hash);
            bool exists=File.Exists(target),publish=!exists;
            if(exists){
                if((File.GetAttributes(target)&FileAttributes.ReparsePoint)!=0)throw new IOException("Invalid attachment file.");
                try{ReadBlockAt(target,hash);}
                catch(IOException){publish=true;}
            }
            if(publish){
                TrackBlock(hash);
                byte[] sealedBytes=ProtectedData.Protect(bytes,BlockContext(hash),DataProtectionScope.CurrentUser);
                string temp=pendingCleanup+".tmp";
                using(var stream=new FileStream(temp,FileMode.CreateNew,FileAccess.Write,FileShare.None)){
                    stream.Write(sealedBytes,0,sealedBytes.Length);
                    stream.Flush(true);
                }
                // A verified backup can repair a damaged block. Check the new
                // protected bytes against the same digest before replacing it.
                ReadBlockAt(temp,hash);
                if(exists)File.Replace(temp,target,null);
                else File.Move(temp,target);
            }
            Execute("INSERT INTO attachment_blocks VALUES(?,?,?)",token,DecimalText(index),hash);
        }

        private void ForgetSavedAttachments(string id){
            string scope=id==null?"owner IS NOT NULL":"owner=?";
            string[] args=id==null?new string[0]:new[]{id};
            foreach(var row in Query("SELECT DISTINCT digest FROM attachment_blocks JOIN attachment_files USING(token) WHERE "+scope,args))
                TrackBlock(row[0]);
            Execute("DELETE FROM attachment_files WHERE "+scope,args);
        }
        // A pending marker survives a crash between file publication and SQL commit.
        // Normal cleanup checks just the hashes touched by the completed transaction.
        private void TrackBlock(string hash){
            if(pendingCleanup==null){
                Directory.CreateDirectory(blockFolder);
                BlockPath(hash);
                string marker=Path.Combine(blockFolder,Guid.NewGuid().ToString("N")+".pending");
                using(var stream=new FileStream(marker,FileMode.CreateNew,FileAccess.Write,FileShare.None))stream.Flush(true);
                pendingCleanup=marker;
            }
            changedBlocks.Add(hash);
        }
        private void RecoverBlockCleanup(){
            if(!Directory.Exists(blockFolder))return;
            try{
                foreach(string path in Directory.GetFiles(blockFolder,"*.pending")){
                    Guid marker;
                    if(!Guid.TryParseExact(Path.GetFileNameWithoutExtension(path),"N",out marker))continue;
                    pendingCleanup=path;
                    FinishBlockCleanup(true);
                }
            }catch(IOException){}catch(UnauthorizedAccessException){}
        }
        private void FinishBlockCleanup(bool interrupted=false){
            if(pendingCleanup==null)return;
            try{
                // Other activations can open this database. Exclude writers while
                // testing the final references and unlinking unowned blocks.
                Execute("BEGIN IMMEDIATE");
                try{
                    if((File.GetAttributes(blockFolder)&FileAttributes.ReparsePoint)!=0)throw new IOException("Invalid attachment folder.");
                    if(interrupted)foreach(string path in Directory.EnumerateFiles(blockFolder,"*.block")){
                        string hash=Path.GetFileNameWithoutExtension(path);
                        if(IsDigest(hash))changedBlocks.Add(hash);
                    }
                    using(var query=new Statement(this,"SELECT 1 FROM attachment_blocks WHERE digest=? LIMIT 1")){
                        foreach(string hash in changedBlocks)if(query.Rows(new[]{hash}).Count==0)File.Delete(BlockPath(hash));
                    }
                    File.Delete(pendingCleanup+".tmp");
                    File.Delete(pendingCleanup);
                    Execute("COMMIT");
                }catch{Execute("ROLLBACK");throw;}
            }catch(Exception error){
                // Cleanup cannot turn a committed save into a failed one. Retry on open.
                System.Diagnostics.Trace.WriteLine("Attachment cleanup deferred: "+error.GetType().Name);
            }finally{changedBlocks.Clear();pendingCleanup=null;}
        }
        private void RemoveTestBlocks(){
            if(!Directory.Exists(blockFolder)||(File.GetAttributes(blockFolder)&FileAttributes.ReparsePoint)!=0)return;
            foreach(string file in Directory.GetFiles(blockFolder,"*.block"))
                if(IsDigest(Path.GetFileNameWithoutExtension(file)))File.Delete(file);
            Directory.Delete(blockFolder);
        }

        private void ExpireFileParts(string drafts){
            var stale=Query("SELECT token FROM attachment_files WHERE owner IS NULL AND touched<strftime('%s','now')-86400 AND instr(?,token)=0",drafts);
            foreach(var row in stale){
                string token=DraftFileId(row[0]);
                if(!String.IsNullOrEmpty(workspaceFolder)&&File.Exists(Path.Combine(workspaceFolder,"incoming-shares",token+".share")))continue;
                Execute("DELETE FROM attachment_files WHERE owner IS NULL AND token=?",token);
            }
        }

        private static string DecimalText(long n){return n.ToString(CultureInfo.InvariantCulture);}
        internal static long PartIndex(Dictionary<string,object> request){
            object value;
            if(!request.TryGetValue("index",out value)||!(value is int||value is long)||Convert.ToInt64(value)<0)
                throw new ArgumentException("Invalid file part index.");
            return Convert.ToInt64(value);
        }

        private static byte[] Context(string token,long index){
            return Encoding.ASCII.GetBytes("Kritado file part 1/"+token+"/"+DecimalText(index));
        }

        internal void StagePart(string id,long index,string content){
            if(content.Length>PartBytes/3*4||!ValidAttachment(content))throw new ArgumentException("Invalid file part.");
            AppendPart(id,index,Convert.FromBase64String(content));
        }

        internal void AppendPart(string token,long index,byte[] bytes){
            DraftFileId(token);
            if(bytes.Length==0||bytes.Length>PartBytes||index<0)throw new ArgumentException("Invalid file part.");
            long offset=checked(index*PartBytes);
            var protectedBytes=ProtectedData.Protect(bytes,Context(token,index),DataProtectionScope.CurrentUser);
            string payload=Convert.ToBase64String(protectedBytes);
            lock(mutex){
                if(disposed)throw new ObjectDisposedException("Workspace");
                Execute("BEGIN IMMEDIATE");
                try{
                    if(index==0)Execute("INSERT INTO attachment_files VALUES(?,NULL,0,strftime('%s','now'))",token);
                    Execute("UPDATE attachment_files SET bytes=?,touched=strftime('%s','now') WHERE token=? AND owner IS NULL AND bytes=?",
                        DecimalText(checked(offset+bytes.Length)),token,DecimalText(offset));
                    if(Query("SELECT changes()")[0][0]!="1")throw new IOException("File parts must be added in order.");
                    Execute("INSERT INTO attachment_parts VALUES(?,?,?)",token,DecimalText(index),payload);
                    Execute("COMMIT");
                }catch{Execute("ROLLBACK");throw;}
            }
        }

        internal void ReleaseStagedFile(string token){
            lock(mutex)if(!disposed)Execute("DELETE FROM attachment_files WHERE token=? AND owner IS NULL",DraftFileId(token));
        }
        internal void StageStream(string token,Stream source){
            long size=source.Length;
            if(size<=0)throw new IOException("The file is empty.");
            bool started=false;
            try{
                byte[] part=new byte[PartBytes];
                for(long index=0,left=size;left>0;index++,left-=part.Length){
                    if(left<part.Length)part=new byte[(int)left];
                    for(int n=0;n<part.Length;){
                        int got=source.Read(part,n,part.Length-n);
                        if(got==0)throw new IOException("The file changed while reading.");
                        n+=got;
                    }
                    AppendPart(token,index,part);
                    started=true;
                }
                if(source.ReadByte()!=-1)throw new IOException("The file changed while reading.");
            }catch{
                // A failed initial INSERT may mean this token belongs to another draft.
                try{if(started)ReleaseStagedFile(token);}
                catch(IOException){/* Expiry also handles abandoned writes after a disk-full error. */}
                throw;
            }
        }

        private void SaveInline(string id,string content){
            if(String.IsNullOrEmpty(content)||!ValidAttachment(content))throw new ArgumentException("Invalid inline attachment.");
            byte[] bytes=Convert.FromBase64String(content);
            string token=Guid.NewGuid().ToString("D");
            Execute("INSERT INTO attachment_files VALUES(?,?,?,strftime('%s','now'))",token,id,DecimalText(bytes.LongLength));
            for(int offset=0;offset<bytes.Length;offset+=PartBytes){
                var part=new byte[Math.Min(PartBytes,bytes.Length-offset)];
                Buffer.BlockCopy(bytes,offset,part,0,part.Length);
                SaveBlock(token,offset/PartBytes,part);
            }
        }
        private void PublishParts(string token,long size){
            long count=1+(size-1)/PartBytes;
            if(size<=0||Query("SELECT count(*) FROM attachment_parts WHERE token=?",token)[0][0]!=DecimalText(count))
                throw new IOException("The original attachment is incomplete.");
            for(long index=0;index<count;index++){
                byte[] bytes=ReadLegacyPart(token,index);
                if(bytes.LongLength!=Math.Min(PartBytes,size-index*PartBytes))throw new IOException("The original attachment is incomplete.");
                SaveBlock(token,index,bytes);
            }
            Execute("DELETE FROM attachment_parts WHERE token=?",token);
        }
        private long InstallAttachment(string id,Dictionary<string,object> value){
            ForgetSavedAttachments(id);
            // An earlier client cannot resolve the new on-disk references.
            Execute("PRAGMA user_version=6");
            value.Remove("staged");
            string content;
            if(value.ContainsKey("draftFile")){
                if(value.ContainsKey("content"))throw new ArgumentException("Conflicting attachment content.");
                string token=DraftFileId(Read(value,"draftFile"));
                value.Remove("draftFile");
                var rows=Query("SELECT bytes FROM attachment_files WHERE token=? AND owner IS NULL",token);
                if(rows.Count!=0){
                    long bytes=Int64.Parse(rows[0][0],CultureInfo.InvariantCulture);
                    if(bytes<=0||value.ContainsKey("byteLength")&&Number(value,"byteLength")!=bytes)
                        throw new ArgumentException("The staged attachment is incomplete.");
                    value["byteLength"]=bytes;
                    PublishParts(token,bytes);
                    Execute("UPDATE attachment_files SET owner=? WHERE token=?",id,token);
                    return checked((bytes+2)/3*4);
                }
                content=ReadDraftFile(token);
            }else content=Read(value,"content");
            SaveInline(id,content);
            value.Remove("content");
            value.Remove("byteLength");
            return content.Length;
        }

        // Keep the bridge's small-file contract independent of the storage format.
        private void LoadInlineContent(Dictionary<string,object> value,string legacy){
            if(legacy!=null){value["content"]=LocalProtection.Decrypt(legacy);return;}
            if(value.ContainsKey("byteLength"))return;
            using(var source=OpenAttachment(Read(value,"id"),false))
                value["content"]=Convert.ToBase64String(FileInput.Read(source,FileLimit));
        }

        // The UI offers this conversion only after a protected export and confirmation.
        // An UPDATE leaves the record identity, sync revision and payload unchanged.
        internal object StorageUpgrade(bool apply){
            string pending="SELECT r.id FROM records r LEFT JOIN attachment_files f ON f.owner=r.id "+
                "WHERE r.kind='attachment' AND (r.content IS NOT NULL OR f.token IS NULL OR f.bytes<=0 OR "+
                "(SELECT count(*) FROM attachment_blocks b WHERE b.token=f.token)<>1+(f.bytes-1)/"+DecimalText(PartBytes)+")";
            lock(mutex){
                if(!apply)return new{needed=Query(pending+" LIMIT 1").Count!=0};
                Execute("BEGIN IMMEDIATE");
                try{
                    // A workspace can already contain new files alongside old ones.
                    // Validate the existing blocks too before releasing any old bytes.
                    foreach(var block in Query("SELECT DISTINCT digest FROM attachment_blocks"))ReadBlock(block[0]);
                    var legacy=Query(pending);
                    foreach(var entry in legacy){
                        string id=entry[0];
                        var row=Query("SELECT payload,content FROM records WHERE kind='attachment' AND id=?",id)[0];
                        var value=DecodeRecord(row[0]);
                        var saved=Query("SELECT token,bytes FROM attachment_files WHERE owner=?",id);
                        if(row[1]!=null&&saved.Count==0&&!value.ContainsKey("byteLength")){
                            SaveInline(id,LocalProtection.Decrypt(row[1]));
                            Execute("UPDATE records SET content=NULL WHERE kind='attachment' AND id=?",id);
                        }else if(row[1]==null&&saved.Count==1){
                            long bytes=Int64.Parse(saved[0][1],CultureInfo.InvariantCulture);
                            if(Number(value,"byteLength")!=bytes)throw new IOException("An original attachment changed size.");
                            PublishParts(saved[0][0],bytes);
                        }else throw new IOException("An original attachment is missing or ambiguous.");
                    }
                    if(Query(pending+" LIMIT 1").Count!=0)throw new IOException("Attachment migration is incomplete.");
                    if(legacy.Count!=0)Execute("PRAGMA user_version=6");
                    Execute("COMMIT");
                    return new{needed=false};
                }catch{Execute("ROLLBACK");throw;}
                finally{FinishBlockCleanup();}
            }
        }

        private byte[] ReadPart(string token,long index){
            lock(mutex){
                var rows=Query("SELECT digest FROM attachment_blocks WHERE token=? AND part=?",token,DecimalText(index));
                if(rows.Count!=0)return ReadBlock(rows[0][0]);
                return ReadLegacyPart(token,index);
            }
        }
        private byte[] ReadLegacyPart(string token,long index){
            string content;
            lock(mutex){
                if(disposed)throw new ObjectDisposedException("Workspace");
                var rows=Query("SELECT content FROM attachment_parts WHERE token=? AND part=?",token,DecimalText(index));
                if(rows.Count==0)throw new IOException("The saved file is incomplete.");
                content=rows[0][0];
            }
            try{
                return ProtectedData.Unprotect(Convert.FromBase64String(content),Context(token,index),DataProtectionScope.CurrentUser);
            }catch(CryptographicException e){throw new IOException("Could not verify this file on this device.",e);}
        }

        internal Stream OpenAttachment(string id,bool? requestDraft=null){
            lock(mutex){
                if(disposed)throw new ObjectDisposedException("Workspace");
                bool draft=requestDraft??Query("SELECT 1 FROM records WHERE kind='attachment' AND id=?",Id(id)).Count==0;
                var rows=draft?Query("SELECT token,bytes FROM attachment_files WHERE token=? AND owner IS NULL",DraftFileId(id)):
                    Query("SELECT token,bytes FROM attachment_files WHERE owner=?",Id(id));
                if(rows.Count!=0)return new PartStream(this,rows[0][0],Int64.Parse(rows[0][1],CultureInfo.InvariantCulture));
                var inline=draft?Query("SELECT content FROM draft_files WHERE id=?",id):
                    Query("SELECT content FROM records WHERE kind='attachment' AND id=?",id);
                if(inline.Count==0||inline[0][0]==null)throw new IOException("The attachment is unavailable.");
                string content=LocalProtection.Decrypt(inline[0][0]);
                if(!ValidAttachment(content))throw new IOException("The attachment is unavailable.");
                return new MemoryStream(Convert.FromBase64String(content),false);
            }
        }

        internal string FilePart(string id,long index,bool draft){
            using(var input=OpenAttachment(id,draft)){
                long start=checked(index*PartBytes);
                if(start<0||start>=input.Length)throw new IOException("File part is unavailable.");
                input.Position=start;
                var bytes=new byte[(int)Math.Min(PartBytes,input.Length-start)];
                int count=input.Read(bytes,0,bytes.Length);
                if(count!=bytes.Length)throw new IOException("The saved file is incomplete.");
                return Convert.ToBase64String(bytes);
            }
        }

        // PDF readers can seek to individual pages. Decode only the current piece.
        private sealed class PartStream : Stream {
            private readonly Store store;
            private readonly string token;
            private readonly long length;
            private long position,loaded=-1;
            private byte[] bytes;
            internal PartStream(Store owner,string key,long size){store=owner;token=key;length=size;}
            public override bool CanRead{get{return true;}}
            public override bool CanSeek{get{return true;}}
            public override bool CanWrite{get{return false;}}
            public override long Length{get{return length;}}
            public override long Position{get{return position;}set{Seek(value,SeekOrigin.Begin);}}
            public override long Seek(long offset,SeekOrigin origin){
                long target=checked((origin==SeekOrigin.End?length:origin==SeekOrigin.Current?position:0)+offset);
                if(target<0)throw new IOException("Invalid file position.");
                return position=target;
            }
            public override int Read(byte[] buffer,int offset,int count){
                int copied=0;
                while(position<length&&copied<count){
                    long index=position/PartBytes;
                    if(index!=loaded){
                        var part=store.ReadPart(token,index);
                        if(part.Length!=Math.Min(PartBytes,length-index*PartBytes))throw new IOException("The saved file is incomplete.");
                        loaded=index;bytes=part;
                    }
                    int start=(int)(position%PartBytes),n=Math.Min(count-copied,bytes.Length-start);
                    Buffer.BlockCopy(bytes,start,buffer,offset+copied,n);
                    copied+=n;position+=n;
                }
                return copied;
            }
            public override void Flush(){}
            public override void SetLength(long value){throw new NotSupportedException();}
            public override void Write(byte[] buffer,int offset,int count){throw new NotSupportedException();}
        }
    }
}
