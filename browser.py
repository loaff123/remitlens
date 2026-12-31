"""Black box subpath tests. Use --live after deployment, with the same staged files."""
import argparse
import re
from contextlib import contextmanager
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
import json
from pathlib import Path
import shutil
import subprocess
import threading
from urllib.parse import urljoin
from urllib.request import urlopen
from playwright.sync_api import sync_playwright
from release import ROOT, WEB


class Quiet(SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass


@contextmanager
def serve(path, live):
    if live:
        yield 'https://loaff123.github.io/remitlens/'
        return
    with ThreadingHTTPServer(('127.0.0.1', 0), partial(Quiet, directory=path)) as server:
        threading.Thread(target=server.serve_forever, daemon=True).start()
        try:
            yield f'http://127.0.0.1:{server.server_port}/remitlens/'
        finally:
            server.shutdown()


def run(browser, base, width, height, folder, axe):
    page = browser.new_page(viewport=dict(width=width, height=height), has_touch=width<=390)
    page.set_default_timeout(8000)
    errors, hits, scans = [], set(), []
    page.on('pageerror', lambda e: errors.append(str(e)))
    page.on('console', lambda m: errors.append(m.text) if m.type in ('warning','error') else None)
    page.on('requestfailed', lambda r: errors.append((r.url,r.failure)))
    page.on('response',lambda r:hits.add(r.url) if r.ok or r.status==304 else errors.append(r.status))
    loc=page.locator

    def layout():
        assert page.evaluate('document.documentElement.scrollWidth <= innerWidth')

    def audit(stage):
        if not axe:
            return
        if not page.evaluate("typeof axe === 'object'"):
            page.add_script_tag(path=axe)
        result=page.evaluate("""async () => {
          const a=await axe.run(document,{runOnly:{type:'tag',values:['wcag2a','wcag2aa','wcag21a','wcag21aa']}})
          return {pass:a.passes.length, review:a.incomplete.flatMap(v=>v.nodes.map(n=>[v.id,n.target[0],n.failureSummary])),
            violations:a.violations.map(v=>[v.id,v.nodes.slice(0,2).map(n=>[n.target,n.failureSummary])])}
        }""")
        review=result.pop('review')
        for rule,target,reason in review:
            assert rule=='color-contrast',(stage,target,reason)
            assert target in ['#rank','#sample','#raw','#editTitle','#error','#use','#cancel','#sheet','#asjson','label[for="raw"]'],(stage,target,reason)
            # Test text contrast against the opaque background directly.
            assert loc(target).evaluate("""e=>{
              const luminance=s=>{
                const v=s.match(/[0-9]+/g).map(Number).map(n=>n/255).map(x=>x<=.04045?x/12.92:((x+.055)/1.055)**2.4)
                return .2126*v[0]+.7152*v[1]+.0722*v[2]
              }
              e.scrollIntoView({block:'center'})
              const r=e.getBoundingClientRect(),style=getComputedStyle(e)
              const bg=style.backgroundColor==='rgba(0, 0, 0, 0)'?getComputedStyle(e.parentElement).backgroundColor:style.backgroundColor
              const a=luminance(style.color), b=luminance(bg)
              return bg.startsWith('rgb(') && (Math.max(a,b)+.05)/(Math.min(a,b)+.05)>=4.5 &&
                [.2,.5,.8].every(i=>[.3,.7].every(j=>document.elementFromPoint(r.left+i*r.width,r.top+j*r.height)===e))
            }"""),target
        result['contrastChecks']=len(review)
        assert not result['violations'],(width,stage,result)
        scans.append([stage,result])

    def save(sel):
        with page.expect_download() as info:
            loc(sel).click()
        return info.value.path().read_bytes()

    def shots(suffix):
        page.evaluate("window.scrollTo(0,0)")
        page.mouse.move(0,0)
        layout()
        page.screenshot(path=folder/f'{width}{suffix}.jpg',full_page=True,quality=82)

    page.goto(base,wait_until='networkidle')
    assert {base,*[base+f for f in WEB if f.endswith(('.mjs','.css'))]}<=hits,hits
    def stats():
        return loc('#stats strong').all_text_contents()
    assert stats()==['$303.00','5 / 5','2','4']
    assert 'Sale-E' in loc('#question').inner_text()
    shots('')
    audit('default')
    raw=save('#save')
    assert json.loads(raw)==json.loads(Path('example.json').read_text())
    assert save('#csv')==subprocess.check_output(['node','cli.mjs','demo','--csv'])
    assert save('#result')==Path('evidence/demo.json').read_bytes()
    loc('#list button').first.press('Enter')
    assert 'Sale-C' in loc('#support').inner_text()
    loc('#forward').press('Space')
    assert loc('#rank').input_value()=='2'
    loc('#rank').fill('5')
    loc('#rank').press('Enter')
    assert loc('#bad').inner_text()
    loc('#rank').fill('4')
    loc('#rank').press('Enter')
    assert save('#result')==subprocess.check_output(['node','cli.mjs','demo','4'])
    loc('#yes').press('Enter')
    assert stats()[-1]=='2'
    loc('#lang').click()
    assert loc('html').get_attribute('lang')=='zh-CN'
    shots('-zh')
    audit('conditional')
    loc('#no').click()
    assert stats()[-1]=='1' and loc('#no').is_hidden()
    loc('#undo').click()
    assert stats()[-1]=='2'
    loc('#undo').click()
    assert stats()[-1]=='4'
    loc('#sample').select_option('1')
    assert stats()[:2]==['$130.00','2 / 3']
    loc('#sample').select_option('2')
    assert stats()[-1]=='2'
    loc('#edit').click()
    loc('#raw').fill('L,1,2\nD,D1,2026-06-02,A,400\nE,E1,2026-06-01,A,500\nE,E2,2026-06-02,A,-100')
    loc('#use').click()
    assert stats()==['$4.00','1 / 1','1','1']
    assert loc('#sample').input_value()=='3'
    loc('#sample').select_option('0')
    loc('#sample').select_option('3')
    assert stats()[0]=='$4.00'
    loc('#edit').click()
    loc('#asjson').click()
    loc('#raw').fill('{')
    loc('#use').click()
    assert 'JSON' in loc('#error').inner_text()
    loc('#raw').fill(raw.decode().replace('5000','4999.9999999999999',1))
    loc('#use').click()
    assert '整数' in loc('#error').inner_text()
    invalid=json.loads(raw)
    invalid['entries'][0][0]='<img>'
    loc('#raw').fill(json.dumps(invalid))
    loc('#use').click()
    assert '编号' in loc('#error').inner_text()
    invalid=json.loads(raw)
    invalid['checks']=[['P-301','Refund-J',True]]
    loc('#raw').fill(json.dumps(invalid))
    loc('#use').click()
    assert '条件' in loc('#error').inner_text()
    audit('editor')
    loc('#raw').fill(raw.decode())
    loc('#use').click()
    assert save('#save')==raw
    if width==320:
        big=dict(lag=0,cap=1,checks=[],deposits=[],entries=[])
        for i in range(200):
            group='Channel'+str(i//2)
            big['deposits'].append(['LongDepositLabel0000'+str(i),'2026-05-20',group,9999999999])
            big['entries'].append(['LongEntryLabel0000'+str(i),'2026-05-20',group,9999999999])
        loc('#edit').click()
        loc('#asjson').click()
        loc('#raw').fill(json.dumps(big))
        loc('#use').click()
        assert stats()[-1]==str(2**100)
        loc('#rank').fill(str(2**100))
        loc('#rank').press('Enter')
        assert loc('#forward').is_disabled()
        layout()
    page.reload(wait_until='networkidle')
    assert stats()==['$303.00','5 / 5','2','4'] and loc('html').get_attribute('lang')=='en'
    assert not errors and all(s.startswith(base) for s in hits),(errors,hits)
    print(json.dumps(dict(width=width,height=height,scans=scans,errors=errors,
                          resources=sorted(s[len(base):] for s in hits))),flush=True)
    page.close()
if __name__=='__main__':
    parser=argparse.ArgumentParser()
    parser.add_argument('output',type=Path)
    parser.add_argument('--live',action='store_true')
    parser.add_argument('--axe',type=Path)
    args=parser.parse_args()
    args.output.mkdir(exist_ok=True,parents=True)
    target=args.output/'stage'/'remitlens'
    target.mkdir(exist_ok=True,parents=True)
    for f in WEB:
        shutil.copyfile(ROOT/f,target/f)
    assert sorted(p.name for p in target.iterdir())==sorted(WEB)
    with serve(target.parent,args.live) as base,sync_playwright() as pw:
        b=pw.chromium.launch(executable_path=shutil.which('chromium'))
        print('Chromium',b.version,'live' if args.live else 'staged')
        for f in WEB:
            if f=='.nojekyll':
                continue
            with urlopen(urljoin(base, '' if f=='index.html' else f),timeout=20) as r:
                assert r.status==200 and r.read()==(ROOT/f).read_bytes(),(f,r.status)
        for w,h in [(1366,900),(390,844),(320,740),(768,1024)]:
            run(b,base,w,h,args.output,args.axe)
        b.close()
