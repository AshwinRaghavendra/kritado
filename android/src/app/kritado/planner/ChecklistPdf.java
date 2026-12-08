package app.kritado.planner;

import android.content.Context;
import android.graphics.Canvas;
import android.graphics.Paint;
import android.graphics.Typeface;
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
    private static final int WIDTH=595, HEIGHT=842, MARGIN=42, INDENT=20;

    static byte[] render(Context context,JSONObject data) throws IOException,JSONException {
        JSONArray rows=data.getJSONArray("rows");
        if(rows.length()<1||rows.length()>1000)throw new IOException("Share between 1 and 1,000 tasks.");
        TextPaint ink=new TextPaint(Paint.ANTI_ALIAS_FLAG);
        String font=data.optString("font");
        int fontId="tiro".equals(font)?R.font.tiro:"atkinson".equals(font)?R.font.atkinson:"noto".equals(font)?R.font.noto:R.font.ubuntu_sans;
        Typeface face=context.getResources().getFont(fontId);
        ink.setTextSize(20);ink.setTypeface(Typeface.create(face,Typeface.BOLD));
        PdfDocument pdf=new PdfDocument();
        try(ByteArrayOutputStream bytes=new ByteArrayOutputStream()){
            int number=1, y=MARGIN;
            PdfDocument.Page page=page(pdf,number);
            try{
                StaticLayout title=layout(data.getString("title"),ink,WIDTH-2*MARGIN);
                draw(page.getCanvas(),title,MARGIN,y);y+=title.getHeight()+15;
                ink.setTextSize(12);ink.setTypeface(face);
                for(int i=0;i<rows.length();i++){
                    JSONObject row=rows.getJSONObject(i);
                    StaticLayout line=layout(row.getString("title"),ink,WIDTH-2*MARGIN-INDENT);
                    if(y+line.getHeight()>HEIGHT-MARGIN){
                        pdf.finishPage(page);page=page(pdf,++number);y=MARGIN;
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
        }finally{pdf.close();}
    }
    private static PdfDocument.Page page(PdfDocument document,int number){
        return document.startPage(new PdfDocument.PageInfo.Builder(WIDTH,HEIGHT,number).create());
    }
    private static StaticLayout layout(String title,TextPaint paint,int width) throws IOException {
        if(title.length()>500)throw new IOException("The checklist contains an invalid title.");
        String text=title.replaceAll("\\s+"," ").trim();
        return StaticLayout.Builder.obtain(text,0,text.length(),paint,width)
            .setAlignment(Layout.Alignment.ALIGN_NORMAL).setIncludePad(false).build();
    }
    private static void draw(Canvas canvas,StaticLayout layout,int x,int y){
        canvas.save();canvas.translate(x,y);layout.draw(canvas);canvas.restore();
    }
}
