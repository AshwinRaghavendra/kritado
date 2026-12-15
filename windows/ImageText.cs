using System;
using System.Collections.Generic;
using System.IO;
using System.Text;
using System.Threading.Tasks;
using Windows.Graphics.Imaging;
using Windows.Media.Ocr;
using Windows.Storage.Streams;

namespace Kritado {
    internal static class ImageText {
        private const string InvalidImage="Choose a PNG, JPEG or WebP image.";
        private sealed class CaptureError : ArgumentException {
            internal CaptureError(string message):base(message){}
        }

        // Both thumbnailing and OCR select known decoders from a bounded header.
        private static async Task<SoftwareBitmap> Decode(Stream input,double edge,string expected=null){
            byte[] head=new byte[12];
            if(input.Read(head,0,head.Length)!=head.Length)throw new CaptureError(InvalidImage);
            input.Position=0;
            string mime=FileInput.ImageType(head);
            if(mime==null||expected!=null&&mime!=expected)throw new CaptureError(InvalidImage);
            Guid codec=mime=="image/png"?BitmapDecoder.PngDecoderId:
                mime=="image/jpeg"?BitmapDecoder.JpegDecoderId:BitmapDecoder.WebpDecoderId;
            using(var stream=input.AsRandomAccessStream()){
                var decoder=await BitmapDecoder.CreateAsync(codec,stream);
                if(decoder.FrameCount!=1)throw new CaptureError("Choose a still image or take a screenshot.");
                uint width=decoder.PixelWidth,height=decoder.PixelHeight;
                if(width==0||height==0||width>8192||height>8192||(long)width*height>30000000)
                    throw new CaptureError("Crop the image to the appointment details and try again.");
                double scale=Math.Min(1,edge/Math.Max(width,height));
                var transform=new BitmapTransform{
                    ScaledWidth=(uint)Math.Max(1,Math.Round(width*scale)),
                    ScaledHeight=(uint)Math.Max(1,Math.Round(height*scale))
                };
                return await decoder.GetSoftwareBitmapAsync(BitmapPixelFormat.Bgra8,BitmapAlphaMode.Ignore,
                    transform,ExifOrientationMode.RespectExifOrientation,ColorManagementMode.DoNotColorManage);
            }
        }

        internal static async Task<string> Preview(Store store,Dictionary<string,object> request){
            double edge=Store.Number(request,"edge");
            if(edge!=320&&edge!=1600)throw new ArgumentException("Invalid preview size.");
            try{
                using(var input=store.OpenAttachment(Store.Read(request,"id"),Store.Flag(request,"draft")))
                using(var bitmap=await Decode(input,edge))
                using(var output=new InMemoryRandomAccessStream()){
                    var encoder=await BitmapEncoder.CreateAsync(BitmapEncoder.JpegEncoderId,output);
                    encoder.SetSoftwareBitmap(bitmap);
                    await encoder.FlushAsync();
                    if(output.Size==0||output.Size>Store.FileLimit)throw new InvalidDataException();
                    output.Seek(0);
                    using(var reader=new DataReader(output.GetInputStreamAt(0))){
                        uint length=await reader.LoadAsync((uint)output.Size);
                        var bytes=new byte[length];reader.ReadBytes(bytes);
                        return Convert.ToBase64String(bytes);
                    }
                }
            }catch(Exception){throw new ArgumentException("Image preview unavailable. Save the original to open it.");}
        }

        internal static async Task<string> Recognize(Store store,string profile,Dictionary<string,object> request){
            try{
                string id=Store.Read(request,"id");
                bool draft=Store.Flag(request,"draft");
                if(draft&&(id==""||request.ContainsKey("content")))throw new CaptureError(InvalidImage);
                string content=draft?"":id==""?Store.Read(request,"content"):IncomingShare.Content(profile,id);
                var engine=OcrEngine.TryCreateFromUserProfileLanguages();
                if(engine==null)throw new CaptureError("Install a text recognition language in Windows Settings or paste the text instead.");
                if((id==""||content!="")&&!Store.ValidAttachment(content))throw new CaptureError(InvalidImage);
                using(var input=content==""?store.OpenAttachment(id,true):new MemoryStream(Convert.FromBase64String(content),false))
                using(var bitmap=await Decode(input,Math.Min(3000u,OcrEngine.MaxImageDimension),id==""?Store.Read(request,"mime"):null)){
                    var result=await engine.RecognizeAsync(bitmap);
                    var text=new StringBuilder();
                    foreach(var line in result.Lines){
                        if(text.Length>0)text.Append('\n');
                        if(line.Text.Length>40000-text.Length)throw new CaptureError("Too much text. Crop the image to the appointment details.");
                        text.Append(line.Text);
                    }
                    if(text.Length==0)throw new CaptureError("No text found. Choose a clearer image or paste the text.");
                    return text.ToString();
                }
            }catch(CaptureError){throw;}
            catch(Exception){throw new ArgumentException("Windows could not read this image. Try a PNG screenshot or paste the text.");}
        }
    }
}
