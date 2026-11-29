using System;
using System.Collections.Generic;
using System.IO;
using System.Windows;
using System.Windows.Media;
using System.Windows.Media.Imaging;
using System.Xml.Linq;

internal static class BrandIcon {
    [STAThread]
    private static void Main(string[] args) {
        XElement image=XDocument.Load(args[0]).Root;
        XNamespace ns="http://www.w3.org/2000/svg";
        XElement panel=image.Element(ns+"rect");
        var bounds=new Rect(0,0,(double)panel.Attribute("width"),(double)panel.Attribute("height"));
        double radius=(double)panel.Attribute("rx");
        var mark=new DrawingGroup();
        using(var artwork=mark.Open()){
            artwork.DrawRoundedRectangle(Brush((string)panel.Attribute("fill")),null,bounds,radius,radius);
            foreach(XElement path in image.Elements(ns+"path")){
                string rule=(string)path.Attribute("fill-rule")=="evenodd"?"F0 ":"F1 ";
                var shape=Geometry.Parse(rule+(string)path.Attribute("d"));
                artwork.DrawGeometry(Brush((string)path.Attribute("fill")),null,shape);
            }
        }
        int[] sizes={16,20,24,32,40,48,64,128,256};
        var frames=new List<byte[]>();
        var requested=new List<int>(sizes);
        if(args.Length>2)requested.AddRange(new[]{44,50,150});
        foreach(int size in requested){
            var drawing=new DrawingVisual();
            using(var canvas=drawing.RenderOpen()){
                canvas.PushTransform(new ScaleTransform(size/bounds.Width,size/bounds.Height));
                canvas.DrawDrawing(mark);
                canvas.Pop();
            }
            var bitmap=new RenderTargetBitmap(size,size,96,96,PixelFormats.Pbgra32);
            bitmap.Render(drawing);
            var png=new PngBitmapEncoder();
            png.Frames.Add(BitmapFrame.Create(bitmap));
            using(var buffer=new MemoryStream()){
                png.Save(buffer);
                if(frames.Count<sizes.Length)frames.Add(buffer.ToArray());
                else File.WriteAllBytes(Path.Combine(args[2],size==50?"StoreLogo.png":"Square"+size+"x"+size+"Logo.png"),buffer.ToArray());
            }
        }
        using(var icon=new BinaryWriter(File.Create(args[1]))){
            icon.Write((ushort)0);icon.Write((ushort)1);icon.Write((ushort)sizes.Length);
            int offset=6+16*sizes.Length;
            for(int i=0;i<sizes.Length;i++){
                byte edge=(byte)(sizes[i]==256?0:sizes[i]);
                icon.Write(edge);icon.Write(edge);icon.Write((byte)0);icon.Write((byte)0);
                icon.Write((ushort)1);icon.Write((ushort)32);icon.Write(frames[i].Length);icon.Write(offset);
                offset+=frames[i].Length;
            }
            foreach(byte[] frame in frames)icon.Write(frame);
        }
    }

    private static Brush Brush(string color) {
        return new SolidColorBrush((Color)ColorConverter.ConvertFromString(color));
    }
}
