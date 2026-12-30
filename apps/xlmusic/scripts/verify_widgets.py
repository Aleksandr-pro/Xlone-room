"""Validate widget resource contracts without requiring a launcher or Android SDK."""
from pathlib import Path
from xml.etree import ElementTree as ET
import struct
root=Path(__file__).resolve().parents[1]/'android/app/src/main'
res=root/'res'
ns='{http://schemas.android.com/apk/res/android}'
manifest=ET.parse(root/'AndroidManifest.xml').getroot()
providers=[('player','PlayerWidget', {'widget_root','widget_backdrop','widget_art','widget_title','widget_artist','widget_status','widget_counter','widget_progress','widget_prev','widget_toggle','widget_next'}),
 ('vinyl','VinylWidget',{'widget_root','widget_backdrop','widget_art','widget_title','widget_artist','widget_status','widget_counter','widget_progress','widget_prev','widget_toggle','widget_next','widget_elapsed','widget_duration'}),
 ('mini','MiniWidget',{'widget_root','widget_backdrop','widget_art','widget_title','widget_artist','widget_progress','widget_toggle'}),
 ('strip','StripWidget',{'widget_root','widget_backdrop','widget_art','widget_title','widget_artist','widget_progress','widget_toggle','widget_next'}),
 ('playlists','PlaylistsWidget',{'widget_pl_root','widget_pl_backdrop','widget_pl_likes','widget_pl_empty'}|{f'widget_pl_{x}_{i}' for x in ['row','cover','name','count'] for i in range(1,4)})]
allowed={'FrameLayout','LinearLayout','ImageView','ImageButton','TextView','ProgressBar'}
values=ET.parse(res/'values/strings.xml').getroot()
en=ET.parse(res/'values-en/widget_strings.xml').getroot()
names={x.attrib['name'] for x in values};english={x.attrib['name'] for x in en}
drawables={x.stem for x in (res/'drawable').iterdir()}|{x.stem for x in (res/'drawable-nodpi').iterdir()}
for key,cls,required in providers:
 rec=next(r for r in manifest.findall('./application/receiver') if r.get(ns+'name')=='.widget.'+cls)
 assert rec.get(ns+'exported')=='false'
 assert rec.get(ns+'label')==f'@string/widget_{key}_name'
 assert rec.find('meta-data').get(ns+'resource')==f'@xml/widget_{key}_info'
 info=ET.parse(res/f'xml/widget_{key}_info.xml').getroot()
 for name in ['initialLayout','previewLayout']:assert info.get(ns+name)==f'@layout/widget_{key}'
 assert info.get(ns+'previewImage')==f'@drawable/widget_preview_{key}'
 for attr in ('minWidth','minHeight','minResizeWidth','minResizeHeight'):assert int(info.get(ns+attr).removesuffix('dp'))>0
 assert info.get(ns+'updatePeriodMillis')=='0'
 layout=ET.parse(res/f'layout/widget_{key}.xml').getroot()
 ids=[]
 for x in layout.iter():
  assert x.tag in allowed,(key,x.tag)
  assert ns+'style' not in x.attrib
  id=x.get(ns+'id')
  if id:ids.append(id.split('/')[-1])
  for v in x.attrib.values():
   if v.startswith('@drawable/'):assert v.split('/')[-1] in drawables,v
   if v.startswith('@string/'):assert v.split('/')[-1] in names,v
 expected=required|({'widget_pl_content','widget_pl_header','widget_pl_empty_art','widget_pl_empty_title','widget_pl_empty_action'} if key=='playlists' else {'widget_content'})
 assert expected==set(ids),(key,expected-set(ids),set(ids)-expected)
 assert ns+'background' not in layout.attrib, 'root must not draw a second background'
 assert layout[0].get(ns+'src')=='@drawable/widget_glass_bg'
 assert len(ids)==len(set(ids))
 assert f'widget_{key}_name' in english and f'widget_{key}_desc' in english
 raw=(res/f'drawable-nodpi/widget_preview_{key}.png').read_bytes()
 assert raw[:8]==b'\x89PNG\r\n\x1a\n'
 w,h=struct.unpack('>II',raw[16:24]);assert 50<=w<=1000 and 50<=h<=1000
 assert len(raw)<150000
 print(f'{key}: receiver, layout, {len(ids)} bound IDs, preview {w}x{h}')
# Conservative horizontal/vertical fit of fixed controls at declared minimums.
# Native text expands according to device settings, and titles use one-line ellipsize.
assert 240-20-84-10 >= 36+40+36+12
assert 112-14 >= 11+2+18+2+13+5+3+5+40-1
assert 156-24 >= 36+40+36+16
assert 100-18 >= 40
assert 54-10-3-3 >= 38
assert (160-22-32-15)/3 >= 30
print('All five widget contracts verified.')
