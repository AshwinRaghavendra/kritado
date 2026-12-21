package app.kritado.planner;

import android.content.Context;
import android.graphics.Bitmap;
import android.graphics.Canvas;
import android.graphics.Paint;
import android.graphics.Rect;
import android.graphics.Typeface;
import android.graphics.drawable.Drawable;
import android.graphics.pdf.PdfDocument;
import android.text.Layout;
import android.text.StaticLayout;
import android.text.TextPaint;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

final class ChecklistPdf {
    private static final int WIDTH=595, HEIGHT=842, MARGIN=42, INDENT=20, BOTTOM=HEIGHT-82;

    static byte[] render(Context context,JSONObject data) throws IOException,JSONException {
        boolean journal=data.optBoolean("journal");
        JSONArray rows=journal?null:data.getJSONArray("rows");
        if(!journal&&(rows.length()<1||rows.length()>1000))throw new IOException("Share between 1 and 1,000 tasks.");
        TextPaint ink=new TextPaint(Paint.ANTI_ALIAS_FLAG);
        String font=data.optString("font");
        int fontId="tiro".equals(font)?R.font.tiro:"atkinson".equals(font)?R.font.atkinson:"noto".equals(font)?R.font.noto:R.font.ubuntu_sans;
        Typeface face=context.getResources().getFont(fontId);
        ScriptFonts fonts=new ScriptFonts(context,font);
        // Rasterize once at print resolution. A drawable drawn at 16pt directly
        // on Android's PDF canvas may be cached at just 16 screen pixels.
        Drawable artwork=context.getResources().getDrawable(R.drawable.app_mark,null);
        Bitmap mark=Bitmap.createBitmap(128,128,Bitmap.Config.ARGB_8888);
        artwork.setBounds(0,0,mark.getWidth(),mark.getHeight());
        artwork.draw(new Canvas(mark));
        ink.setTextSize(20);ink.setTypeface(Typeface.create(face,Typeface.BOLD));
        PdfDocument pdf=new PdfDocument();
        try(ByteArrayOutputStream bytes=new ByteArrayOutputStream()){
            int number=1, y=MARGIN;
            PdfDocument.Page page=page(pdf,number,mark,face);
            try{
                StaticLayout title=layout(fonts,data.getString("title"),ink,WIDTH-2*MARGIN);
                draw(page.getCanvas(),title,MARGIN,y);y+=title.getHeight()+15;
                ink.setTextSize(12);ink.setTypeface(face);
                if(journal){
                    String body=data.getString("body"),date=data.getString("date");
                    if(date.length()!=10||body.length()>160000)throw new IOException("Could not prepare the journal PDF.");
                    CharSequence text=fonts.style(date+"\n\n"+body);
                    StaticLayout writing=StaticLayout.Builder.obtain(text,0,text.length(),ink,WIDTH-2*MARGIN)
                        .setLineSpacing(3,1).setIncludePad(text instanceof android.text.Spanned).build();
                    // Shape once. Move the page break to a line boundary and draw
                    // only that vertical slice, including on very long entries.
                    for(int first=0;first<writing.getLineCount();){
                        int top=writing.getLineTop(first),end=first;
                        while(end<writing.getLineCount()&&writing.getLineBottom(end)-top<=BOTTOM-y)end++;
                        if(end>first){
                            Canvas canvas=page.getCanvas();
                            canvas.save();
                            canvas.clipRect(MARGIN,y,WIDTH-MARGIN,y+writing.getLineBottom(end-1)-top);
                            draw(canvas,writing,MARGIN,y-top);
                            canvas.restore();
                        }else if(y==MARGIN)throw new IOException("This line does not fit on the page.");
                        first=end;
                        if(first<writing.getLineCount()){
                            if(number>=1001)throw new IOException("Too many pages in this journal entry.");
                            pdf.finishPage(page);page=page(pdf,++number,mark,face);y=MARGIN;
                        }
                    }
                }else for(int i=0;i<rows.length();i++){
                    JSONObject row=rows.getJSONObject(i);
                    StaticLayout line=layout(fonts,row.getString("title"),ink,WIDTH-2*MARGIN-INDENT);
                    if(y+line.getHeight()>BOTTOM){
                        pdf.finishPage(page);page=page(pdf,++number,mark,face);y=MARGIN;
                    }
                    Canvas canvas=page.getCanvas();
                    ink.setStyle(Paint.Style.STROKE);ink.setStrokeWidth(1);
                    canvas.drawRect(MARGIN,y+3,MARGIN+10,y+13,ink);
                    if(row.optBoolean("done")){
                        canvas.drawLine(MARGIN+2,y+8,MARGIN+4,y+11,ink);
                        canvas.drawLine(MARGIN+4,y+11,MARGIN+9,y+5,ink);
                    }
                    ink.setStyle(Paint.Style.FILL);
                    draw(canvas,line,MARGIN+INDENT,y);y+=line.getHeight()+8;
                }
            }finally{pdf.finishPage(page);}
            pdf.writeTo(bytes);
            return bytes.toByteArray();
        }finally{pdf.close();mark.recycle();}
    }
    private static PdfDocument.Page page(PdfDocument document,int number,Bitmap mark,Typeface face){
        PdfDocument.Page page=document.startPage(new PdfDocument.PageInfo.Builder(WIDTH,HEIGHT,number).create());
        Canvas canvas=page.getCanvas();
        Paint footer=new Paint(Paint.ANTI_ALIAS_FLAG);
        footer.setColor(0xffdbe3ef);footer.setStrokeWidth(.55f);
        canvas.drawLine(MARGIN,HEIGHT-72,WIDTH-MARGIN,HEIGHT-72,footer);
        footer.setFilterBitmap(true);
        canvas.drawBitmap(mark,null,new Rect(MARGIN,HEIGHT-51,MARGIN+16,HEIGHT-35),footer);
        footer.setColor(0xff526681);footer.setTypeface(Typeface.create(face,Typeface.BOLD));footer.setTextSize(10.5f);
        canvas.drawText("Kritado",MARGIN+21,HEIGHT-39,footer);
        footer.setTypeface(face);footer.setTextAlign(Paint.Align.RIGHT);
        canvas.drawText(String.valueOf(number),WIDTH-MARGIN,HEIGHT-39,footer);
        return page;
    }
    private static StaticLayout layout(ScriptFonts fonts,String title,TextPaint paint,int width) throws IOException {
        if(title.length()>500)throw new IOException("The checklist contains an invalid title.");
        CharSequence text=fonts.style(title.replaceAll("\\s+"," ").trim());
        return StaticLayout.Builder.obtain(text,0,text.length(),paint,width)
            .setAlignment(Layout.Alignment.ALIGN_NORMAL).setIncludePad(text instanceof android.text.Spanned).build();
    }
    private static void draw(Canvas canvas,StaticLayout layout,int x,int y){
        canvas.save();canvas.translate(x,y);layout.draw(canvas);canvas.restore();
    }
}
