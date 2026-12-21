package app.kritado.planner;

import android.content.Context;
import android.content.res.AssetManager;
import android.graphics.Typeface;
import android.text.SpannableStringBuilder;
import android.text.Spanned;
import android.text.TextPaint;
import android.text.style.MetricAffectingSpan;

/** Local text and print share the WebView's font files. Never send custom spans to a launcher. */
final class ScriptFonts {
    private static final int DEFAULT=0, DEVANAGARI=1, KANNADA=2, TELUGU=3;
    private static final String[] FILES={null,"Shobhika.otf","NotoSerifKannada.ttf","NotoSerifTelugu.ttf"};
    private final AssetManager assets;
    private final Typeface[] faces=new Typeface[FILES.length];
    private final int[] sizes;

    // System text uses the reference pairing. PDF and picker text use the
    // same Latin-dependent percentages as app.css, at the current text size.
    ScriptFonts(Context context){this(context,"tiro");}
    ScriptFonts(Context context,String font){
        assets=context.getAssets();
        sizes="atkinson".equals(font) ? new int[]{100,95,101,111} :
            "noto".equals(font) ? new int[]{100,102,108,119} :
            "tiro".equals(font) ? new int[]{100,96,102,112} : new int[]{100,99,105,115};
    }

    private static int script(char ch,int previous){
        // Keep joiners and shared Vedic marks with the preceding syllable.
        if(ch==' '||ch=='-'||ch==0x200c||ch==0x200d)return previous;
        if(previous!=DEFAULT&&((ch>=0x0951&&ch<=0x0954)||ch==0x0964||ch==0x0965||
            (ch>=0x1cd0&&ch<=0x1cff)||ch==0xa8f3))return previous;
        if(ch>=0x0900&&ch<=0x097f||ch>=0x1cd0&&ch<=0x1cff||ch>=0xa8e0&&ch<=0xa8ff)return DEVANAGARI;
        if(ch>=0x0c80&&ch<=0x0cff)return KANNADA;
        if(ch>=0x0c00&&ch<=0x0c7f)return TELUGU;
        return DEFAULT;
    }

    CharSequence style(String text){
        SpannableStringBuilder result=null;
        int current=DEFAULT,start=0;
        for(int i=0;i<=text.length();i++){
            int next=i==text.length()?DEFAULT:script(text.charAt(i),current);
            if(next==current)continue;
            if(current!=DEFAULT){
                if(result==null)result=new SpannableStringBuilder(text);
                if(faces[current]==null)faces[current]=new Typeface.Builder(assets,"app/fonts/"+FILES[current])
                    .setFallback("sans-serif").build();
                if(faces[current]!=null)result.setSpan(new Face(faces[current],sizes[current]/100f),start,i,Spanned.SPAN_EXCLUSIVE_EXCLUSIVE);
            }
            start=i;
            current=next;
        }
        return result==null?text:result;
    }

    // TypefaceSpan(Typeface) requires API 28. Apply the same metrics on API 26+.
    private static final class Face extends MetricAffectingSpan {
        private final Typeface typeface;
        private final float scale;
        Face(Typeface typeface,float scale){
            this.typeface=typeface;
            this.scale=scale;
        }
        @Override public void updateMeasureState(TextPaint paint){
            Typeface original=paint.getTypeface();
            if(original!=null&&original.isBold())paint.setFakeBoldText(true);
            paint.setTypeface(typeface);
            paint.setTextSize(paint.getTextSize()*scale);
        }
        @Override public void updateDrawState(TextPaint paint){updateMeasureState(paint);}
    }
}
