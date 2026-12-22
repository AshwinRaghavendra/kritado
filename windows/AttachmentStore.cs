using System;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using System.Security.Cryptography;
using System.Text;

namespace Kritado {
    internal sealed partial class Store {
        internal const int PartBytes=384*1024;

        // A staged file becomes a saved file by assigning its owner in the same
        // transaction as the record. The protected pieces never need copying.
        private void InitializeFileParts(){
            Execute("CREATE TABLE IF NOT EXISTS attachment_files(token TEXT PRIMARY KEY,owner TEXT UNIQUE,bytes INTEGER NOT NULL,touched INTEGER NOT NULL)");
            Execute("CREATE TABLE IF NOT EXISTS attachment_parts(token TEXT,part INTEGER,content TEXT NOT NULL,PRIMARY KEY(token,part))");
            Execute("CREATE TRIGGER IF NOT EXISTS forget_attachment AFTER DELETE ON attachment_files BEGIN DELETE FROM attachment_parts WHERE token=OLD.token; END");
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

        private long InstallAttachment(string id,Dictionary<string,object> value,out string content){
            Execute("DELETE FROM attachment_files WHERE owner=?",id);
            value.Remove("staged");
            if(value.ContainsKey("draftFile")){
                if(value.ContainsKey("content"))throw new ArgumentException("Conflicting attachment content.");
                string token=DraftFileId(Read(value,"draftFile"));
                value.Remove("draftFile");
                var rows=Query("SELECT bytes FROM attachment_files WHERE token=? AND owner IS NULL",token);
                if(rows.Count!=0){
                    long bytes=Int64.Parse(rows[0][0],CultureInfo.InvariantCulture);
                    if(bytes<=0||value.ContainsKey("byteLength")&&Number(value,"byteLength")!=bytes)
                        throw new ArgumentException("The staged attachment is incomplete.");
                    content=null;
                    value["byteLength"]=bytes;
                    Execute("UPDATE attachment_files SET owner=? WHERE token=?",id,token);
                    // Older releases assume every attachment is inline in records.
                    Execute("PRAGMA user_version=5");
                    return checked((bytes+2)/3*4);
                }
                content=ReadDraftFile(token);
            }else content=Read(value,"content");
            if(!ValidAttachment(content))throw new ArgumentException("Invalid inline attachment.");
            value.Remove("content");
            value.Remove("byteLength");
            return content.Length;
        }

        private byte[] ReadPart(string token,long index){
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
