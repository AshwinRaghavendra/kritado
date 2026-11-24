using System;
using System.Drawing;
using System.Drawing.Text;
using System.IO;
using System.Runtime.InteropServices;

namespace Kritado {
    internal sealed class AppTypography : IDisposable {
        private const uint PrivateResource=0x10;
        private readonly PrivateFontCollection fonts=new PrivateFontCollection();
        private readonly FontFamily[] families=new FontFamily[0];
        private readonly string file=Path.Combine(AppDomain.CurrentDomain.BaseDirectory,"app","fonts","Atkinson.ttf");
        private readonly bool registered;
        internal Font Font { get; private set; }

        internal AppTypography(){
            if(!File.Exists(file))return;
            try{
                fonts.AddFontFile(file);
                families=fonts.Families;
                if(families.Length==0)return;
                Font=new Font(families[0],SystemFonts.MessageBoxFont.SizeInPoints);
                // Native WinForms controls use GDI, while the font object uses GDI+.
                registered=AddFontResourceExW(file,PrivateResource,IntPtr.Zero)>0;
            }catch(ArgumentException error){System.Diagnostics.Trace.WriteLine(error.GetType().Name);}
            catch(ExternalException error){System.Diagnostics.Trace.WriteLine(error.GetType().Name);}
        }
        public void Dispose(){
            if(Font!=null)Font.Dispose();
            foreach(var family in families)family.Dispose();
            fonts.Dispose();
            if(registered)RemoveFontResourceExW(file,PrivateResource,IntPtr.Zero);
        }
        [DllImport("gdi32.dll",CharSet=CharSet.Unicode,ExactSpelling=true)]
        private static extern int AddFontResourceExW(string filename,uint flags,IntPtr reserved);
        [DllImport("gdi32.dll",CharSet=CharSet.Unicode,ExactSpelling=true)]
        private static extern bool RemoveFontResourceExW(string filename,uint flags,IntPtr reserved);
    }
}
