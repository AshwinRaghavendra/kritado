using System;
using System.Collections.Generic;
using System.IO;
using System.Threading.Tasks;
using Windows.Data.Pdf;
using Windows.Storage.Streams;

namespace Kritado {
    internal static class JournalPdf {
        internal static async Task<object> Page(Store store, Dictionary<string,object> request) {
            string id=Store.Read(request,"id");
            int page=(int)Store.Number(request,"page"), edge=(int)Store.Number(request,"edge");
            if(page<0||edge<64||edge>1600)throw new ArgumentException("Invalid PDF page request.");
            using(var input=store.OpenAttachment(id)){
                var signature=new byte[5];
                if(input.Read(signature,0,5)!=5||System.Text.Encoding.ASCII.GetString(signature)!="%PDF-")
                    throw new InvalidDataException("PDF preview unavailable.");
                input.Position=0;
                return await Render(input,page,edge);
            }
        }
        private static async Task<object> Render(Stream input,int page,int edge){
            using(var stream=input.AsRandomAccessStream()){
                var doc=await PdfDocument.LoadFromStreamAsync(stream);
                if((uint)page>=doc.PageCount)throw new InvalidDataException("Page unavailable.");
                using(var item=doc.GetPage((uint)page))
                using(var output=new InMemoryRandomAccessStream()){
                    var size=item.Size;
                    if(!(size.Width>0&&size.Height>0))throw new InvalidDataException("Invalid page size.");
                    var scale=edge/Math.Max(size.Width,size.Height);
                    var options=new PdfPageRenderOptions{DestinationWidth=(uint)Math.Max(1,Math.Round(size.Width*scale)),DestinationHeight=(uint)Math.Max(1,Math.Round(size.Height*scale)),BitmapEncoderId=Windows.Graphics.Imaging.BitmapEncoder.JpegEncoderId};
                    await item.RenderToStreamAsync(output,options);
                    if(output.Size>5*1024*1024)throw new InvalidDataException("Page too large to preview.");
                    output.Seek(0);
                    using(var reader=new DataReader(output.GetInputStreamAt(0))){
                        uint length=await reader.LoadAsync((uint)output.Size);
                        var bytes=new byte[length];reader.ReadBytes(bytes);
                        return new {pages=doc.PageCount,image=Convert.ToBase64String(bytes)};
                    }
                }
            }
        }
    }
}
