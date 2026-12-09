using System;
using System.Collections.Generic;
using System.Drawing;
using System.Drawing.Text;
using System.IO;
using System.Runtime.InteropServices;

namespace Kritado {
    internal sealed class AppFonts : IDisposable {
        private readonly Dictionary<string,AppTypography> loaded=new Dictionary<string,AppTypography>();
        internal Font For(string key) {
            string file=key=="tiro"?"TiroSanskrit.ttf":key=="noto"?"NotoSerif.ttf":key=="atkinson"?"Atkinson.ttf":"UbuntuSans.ttf";
            AppTypography typeface;
            if(!loaded.TryGetValue(file,out typeface)){
                typeface=new AppTypography(file);
                loaded.Add(file,typeface);
            }
            return typeface.Font??SystemFonts.MessageBoxFont;
        }
        public void Dispose(){foreach(var typeface in loaded.Values)typeface.Dispose();}
    }
    internal sealed class AppTypography : IDisposable {
        private const uint PrivateResource=0x10;
        private readonly PrivateFontCollection fonts=new PrivateFontCollection();
        private readonly FontFamily[] families=new FontFamily[0];
        private readonly string file;
        private readonly bool registered;
        internal Font Font { get; private set; }

        internal AppTypography(string asset){
            file=Path.Combine(AppDomain.CurrentDomain.BaseDirectory,"app","fonts",asset);
            if(!File.Exists(file))return;
            try{
                using(var locked=File.OpenRead(file)){
                    string mime;
                    using(var verified=PackagedWeb.Open("/fonts/"+asset,out mime)){
                        if(verified==null)return;
                    }
                    fonts.AddFontFile(file);
                    families=fonts.Families;
                    if(families.Length==0)return;
                    Font=new Font(families[0],SystemFonts.MessageBoxFont.SizeInPoints);
                    // GDI and GDI+ load the same verified file under the read lock.
                    registered=AddFontResourceExW(file,PrivateResource,IntPtr.Zero)>0;
                }
            }catch(IOException error){System.Diagnostics.Trace.WriteLine(error.GetType().Name);}
            catch(UnauthorizedAccessException error){System.Diagnostics.Trace.WriteLine(error.GetType().Name);}
            catch(ArgumentException error){System.Diagnostics.Trace.WriteLine(error.GetType().Name);}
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
