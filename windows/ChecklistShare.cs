using System;
using System.Runtime.InteropServices;
using System.Runtime.InteropServices.WindowsRuntime;
using Windows.ApplicationModel.DataTransfer;
using Windows.Storage;
using Windows.Storage.Streams;

namespace Kritado {
    internal sealed class ChecklistShare : IDisposable {
        private readonly IntPtr window;
        private readonly ShareInterop interop;
        private readonly DataTransferManager manager;
        private string text;
        private byte[] image;
        private StorageFile file;
        private InMemoryRandomAccessStream stream;

        internal ChecklistShare(IntPtr window) {
            this.window=window;
            interop=(ShareInterop)WindowsRuntimeMarshal.GetActivationFactory(typeof(DataTransferManager));
            var iid=new Guid("A5CAEE9B-8708-49D1-8D36-67D25A8DA00C");
            manager=interop.GetForWindow(window,ref iid);
            manager.DataRequested+=OnDataRequested;
        }
        internal void Show(string text, byte[] image, StorageFile file=null) {
            this.text=text;
            this.image=image;
            this.file=file;
            interop.ShowForWindow(window);
        }
        private async void OnDataRequested(DataTransferManager sender,DataRequestedEventArgs args) {
            string currentText=text;
            byte[] currentImage=image;
            StorageFile currentFile=file;
            text=null;image=null;file=null;
            if(currentText==null&&currentImage==null&&currentFile==null){args.Request.FailWithDisplayText("Open Share in Kritado again.");return;}
            var deferral=args.Request.GetDeferral();
            InMemoryRandomAccessStream next=null;
            try{
                var package=args.Request.Data;
                package.Properties.Title=currentFile!=null?currentFile.Name:"Kritado checklist";
                if(currentFile!=null)package.SetStorageItems(new IStorageItem[]{currentFile},true);
                else if(currentImage!=null){
                    next=new InMemoryRandomAccessStream();
                    using(var writer=new DataWriter(next)){
                        writer.WriteBytes(currentImage);
                        await ((Windows.Foundation.IAsyncOperation<uint>)writer.StoreAsync()).AsTask();
                        writer.DetachStream();
                    }
                    next.Seek(0);
                    package.SetBitmap(RandomAccessStreamReference.CreateFromStream(next));
                    if(stream!=null)stream.Dispose();
                    stream=next;next=null;
                }else package.SetText(currentText);
            }catch(Exception){args.Request.FailWithDisplayText("Kritado could not share this checklist.");}
            finally{if(next!=null)next.Dispose();deferral.Complete();}
        }
        public void Dispose(){
            manager.DataRequested-=OnDataRequested;
            if(stream!=null)stream.Dispose();
        }

        [ComImport, Guid("3A3DCD6C-3EAB-43DC-BCDE-45671CE800C8"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
        private interface ShareInterop {
            DataTransferManager GetForWindow(IntPtr window,[In] ref Guid iid);
            void ShowForWindow(IntPtr window);
        }
    }
}
