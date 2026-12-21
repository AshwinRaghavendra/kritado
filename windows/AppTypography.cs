using System;
using System.Collections.Generic;
using System.Drawing;
using System.Drawing.Text;
using System.IO;
using System.Runtime.InteropServices;

namespace Kritado {
    internal sealed class AppFonts : IDisposable {
        private readonly Dictionary<string,AppTypography> loaded=new Dictionary<string,AppTypography>();
        // Devanagari, Kannada and Telugu percentages, in app.css order.
        private static readonly int[] Ubuntu={99,105,115},Atkinson={95,101,111},
            Noto={102,108,119},Tiro={96,102,112};
        private int[] sizes=Ubuntu;
        internal Font For(string key) {
            sizes=key=="tiro"?Tiro:key=="noto"?Noto:key=="atkinson"?Atkinson:Ubuntu;
            string file=key=="tiro"?"TiroSanskrit.ttf":key=="noto"?"NotoSerif.ttf":key=="atkinson"?"Atkinson.ttf":"UbuntuSans.ttf";
            return Load(file)??SystemFonts.MessageBoxFont;
        }
        // A WinForms control has one font. Leave mixed text to the inherited
        // UI font and Windows fallback, and never split a syllable at a mark.
        internal Font ForText(string text) {
            if(String.IsNullOrEmpty(text))return null;
            string file=null;
            foreach(char c in text){
                if(!Char.IsLetterOrDigit(c)||c>='0'&&c<='9')continue;
                string next=(c>='\u0900'&&c<='\u097f'||c>='\ua8e0'&&c<='\ua8ff')?"Shobhika.otf":
                    c>='\u0c80'&&c<='\u0cff'?"NotoSerifKannada.ttf":
                    c>='\u0c00'&&c<='\u0c7f'?"NotoSerifTelugu.ttf":null;
                if(next==null||file!=null&&file!=next)return null;
                file=next;
            }
            if(file==null)return null;
            // Some GDI+ versions cannot load OpenType fonts with CFF outlines.
            int percent=sizes[file=="Shobhika.otf"?0:file=="NotoSerifKannada.ttf"?1:2];
            return Load(file,percent)??(file=="Shobhika.otf"?Load("TiroSanskrit.ttf"):null);
        }
        private Font Load(string file,int percent=100) {
            AppTypography typeface;
            if(!loaded.TryGetValue(file,out typeface)){
                typeface=new AppTypography(file);
                loaded.Add(file,typeface);
            }
            return typeface.AtScale(percent);
        }
        public void Dispose(){foreach(var typeface in loaded.Values)typeface.Dispose();}
    }
    internal sealed class AppTypography : IDisposable {
        private const uint PrivateResource=0x10;
        private readonly PrivateFontCollection fonts=new PrivateFontCollection();
        private readonly FontFamily[] families=new FontFamily[0];
        private readonly string file;
        private readonly bool registered;
        private readonly Dictionary<int,Font> scaled=new Dictionary<int,Font>();
        private readonly FontFamily regular;
        internal Font AtScale(int percent){
            if(regular==null)return null;
            Font font;
            if(!scaled.TryGetValue(percent,out font)){
                try{font=new Font(regular,SystemFonts.MessageBoxFont.SizeInPoints*percent/100f);}
                catch(ArgumentException){font=null;}
                catch(ExternalException){font=null;}
                scaled.Add(percent,font);
            }
            return font;
        }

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
                    if(!families[0].IsStyleAvailable(FontStyle.Regular))return;
                    regular=families[0];
                    // GDI and GDI+ load the same verified file under the read lock.
                    registered=AddFontResourceExW(file,PrivateResource,IntPtr.Zero)>0;
                }
            }catch(IOException error){System.Diagnostics.Trace.WriteLine(error.GetType().Name);}
            catch(UnauthorizedAccessException error){System.Diagnostics.Trace.WriteLine(error.GetType().Name);}
            catch(ArgumentException error){System.Diagnostics.Trace.WriteLine(error.GetType().Name);}
            catch(NotSupportedException error){System.Diagnostics.Trace.WriteLine(error.GetType().Name);}
            catch(ExternalException error){System.Diagnostics.Trace.WriteLine(error.GetType().Name);}
        }
        public void Dispose(){
            foreach(var font in scaled.Values)if(font!=null)font.Dispose();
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
