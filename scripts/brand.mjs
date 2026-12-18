import {mkdirSync, readFileSync, writeFileSync} from 'node:fs';
import {join} from 'node:path';

const namespace = 'xmlns:android="http://schemas.android.com/apk/res/android"';
const attribute = (tag, name) => tag?.match(new RegExp('\\s' + name + '="([^"]+)"'))?.[1];
const isColor = value => /^#[0-9a-f]{6}$/i.test(value);

function vector(paths, size = 108, viewport = 256) {
  return `<vector ${namespace} android:width="${size}dp" android:height="${size}dp" android:viewportWidth="${viewport}" android:viewportHeight="${viewport}">
${paths}
</vector>
`;
}

export function installAndroidBrand(source, resources) {
  const svg = readFileSync(source, 'utf8');
  const panel = svg.match(/<rect\b[^>]*>/)?.[0];
  const background = attribute(panel, 'fill');
  const radius = Number(attribute(panel, 'rx'));
  if (!svg.includes('viewBox="0 0 256 256"') || /<g\b|\stransform=/.test(svg) ||
      !isColor(background) || !Number.isInteger(radius) || radius < 1 || radius > 128) {
    throw new Error('Expected a 256 × 256 Kritado mark with a rounded background and untransformed paths.');
  }
  const paths = [...svg.matchAll(/<path\b[^>]*>/g)].map(([tag]) => {
    const fill = attribute(tag, 'fill');
    const data = attribute(tag, 'd')?.trim().replace(/\s+/g, ' ');
    if (!isColor(fill) || attribute(tag, 'fill-rule') !== 'evenodd' ||
        !data || !/^[MLHVCSQTAZ0-9., +\-]+$/i.test(data)) {
      throw new Error('Each Kritado foreground path requires a fill color, even-odd fill and SVG path data.');
    }
    return {fill, data};
  });
  if (!paths.length) throw new Error('Kritado foreground artwork is missing.');

  const artwork = tint => paths.map(({fill, data}) =>
    `    <path android:fillType="evenOdd" android:fillColor="${tint ?? fill}" android:pathData="${data}"/>`).join('\n');
  const edge = 256 - radius;
  const corner = `A${radius},${radius} 0 0 1`;
  const rounded = `M${radius},0 H${edge} ${corner} 256,${radius} V${edge} ${corner} ${edge},256 H${radius} ${corner} 0,${edge} V${radius} ${corner} ${radius},0 Z`;
  const drawable = join(resources, 'drawable');
  const adaptive = join(resources, 'drawable-v26');
  const values = join(resources, 'values');
  for (const directory of [drawable, adaptive, values]) mkdirSync(directory, {recursive: true});

  // The print mark keeps its rounded square on devices with circular launcher masks.
  writeFileSync(join(values, 'kritado_brand.xml'), `<resources><color name="kritado_icon_background">${background}</color><item type="drawable" name="app_icon">@drawable/app_mark</item></resources>\n`);
  writeFileSync(join(drawable, 'app_mark.xml'), vector(
    `  <path android:fillColor="${background}" android:pathData="${rounded}"/>\n${artwork()}`));

  // Android masks the inner 72dp of each 108dp adaptive layer. Keep the same proportions as the legacy icon.
  writeFileSync(join(drawable, 'app_icon_foreground.xml'), vector(
    `  <group android:pivotX="128" android:pivotY="128" android:scaleX="0.666667" android:scaleY="0.666667">\n${artwork()}\n  </group>`));
  // Use more of the 24dp notification/tile canvas while keeping the curled edges inside the viewport.
  writeFileSync(join(drawable, 'app_icon_glyph.xml'), vector(
    `  <group android:translateX="-24" android:translateY="-24">\n${artwork('#FFFFFF')}\n  </group>`, 24, 208));
  // The themed launcher uses the foreground's alpha channel, including the check and page gaps.
  writeFileSync(join(adaptive, 'app_icon.xml'), `<adaptive-icon ${namespace}>
  <background android:drawable="@color/kritado_icon_background"/>
  <foreground android:drawable="@drawable/app_icon_foreground"/>
  <monochrome android:drawable="@drawable/app_icon_foreground"/>
</adaptive-icon>
`);
}
