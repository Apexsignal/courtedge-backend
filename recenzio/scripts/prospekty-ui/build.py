import json,re,datetime,hashlib
rows=json.load(open('rows.json',encoding='utf-8'))
NOW=datetime.datetime(2026,12,17,tzinfo=datetime.timezone.utc)
ANGLE={'shisha bar vodní dýmky':'Hodně hostů večer – souhlas přes QR kód na stole nebo na účtence.','kadeřnictví':'Klientka je spokojená hned u pokladny – ideální chvíle požádat o recenzi.','barbershop':'Stálí zákazníci chodí pravidelně, recenze se dají sbírat průběžně.','kosmetika':'Klientky jsou loajální a po ošetření spokojené.','nehtové studio':'Klientky chodí pravidelně, každou lze oslovit po návštěvě.','masáže':'Po masáži jsou klienti uvolnění a rádi ocení.','zubař':'Pacienti bývají vděční, ale recenze nepíšou sami.','fyzioterapie':'Po zlepšení potíží jsou pacienti ochotní napsat.','autoservis':'Zákazníci se vracejí pro dobré jméno servisu, recenze rozhodují o výběru.','pneuservis':'Sezónní špičky, rychlý kontakt přes SMS po výměně.','veterinář':'Majitelé zvířat jsou citově zapojení a ochotní ocenit.','fitness':'Členové chodí často, souhlas lze řešit při příchodu.','tetování':'Klient je po dokončení nadšený, obrázek je důkaz.'}
def months(t):
    d=datetime.datetime.fromisoformat(t.replace('Z','+00:00')[:19]+'+00:00')
    return (NOW-d).days/30.4
def why(r):
    n=int(r['recenzi'] or 0); g=float(r['hodnoceni'] or 0)
    p=[]
    p.append(f"Obor: {r['obor']}. Hodnocení {str(g).replace('.',',')} z {n} recenzí.")
    if g and g<4.0: p.append("Hodnocení je nižší, zvažte, zda se vyplatí – recenze nejdřív pomůžou jen kvalitnímu provozu.")
    elif n<10: p.append("Velmi málo recenzí – buď nový/malý podnik, nebo si o recenze nikdo neříká.")
    elif n<=40: p.append("Málo recenzí na provozovnu s dobrým hodnocením – spokojení klienti nepíšou, to je přesně náš příběh.")
    elif n<=100: p.append("Střední počet recenzí – dá se zrychlit tempo a předběhnout konkurenci.")
    elif n<=200: p.append("Už má dost recenzí, nabídka bude méně naléhavá – hodí se jako průběžná péče.")
    else: p.append("Mnoho recenzí – málo pravděpodobný zájem, pořadí spíš nízké.")
    rv=r.get('rev') or []
    if rv:
        ms=sorted(months(x['t']) for x in rv if x.get('t'))
        recent=sum(1 for m in ms if m<=12)
        if ms:
            p.append(f"Z ukázkových {len(rv)} recenzí je nejnovější starší {round(ms[0])} měs.; do roku zpět je jich {recent}. "+("Recenze přibývají pomalu (odhad z ukázky)." if recent<=1 else "Recenze přibývají, ale není jich mnoho (odhad z ukázky)."))
    p.append(ANGLE.get(r['obor'],''))
    k=[]
    if r['telefon']: k.append('telefon')
    if r['web'] and 'instagram' not in r['web'] and 'facebook' not in r['web']: k.append('web')
    elif r['web']: k.append('sociální síť')
    p.append('Kontakt: '+(', '.join(k) if k else 'jen mapa – osobní návštěva')+'.')
    return ' '.join(x for x in p if x)
out=[]
for r in rows:
    m=re.search(r'cid=(\d+)',r['mapa']); i=m.group(1) if m else hashlib.md5(r['mapa'].encode()).hexdigest()[:12]
    adr=r['adresa']; d=re.search(r'Praha[ -]?\d+[^,]*|Praha[^,]*$',adr); 
    rv=r.get('rev') or []
    newest=min((months(x['t']) for x in rv if x.get('t')),default=None)
    out.append({'id':i,'n':r['nazev'],'o':r['obor'],'a':adr,'d':d.group(0).strip() if d else 'Praha','g':float(r['hodnoceni'] or 0),'c':int(r['recenzi'] or 0),'t':r['telefon'],'w':r['web'],'m':r['mapa'],'s':r['skore'],'why':why(r) if r.get('rev') is not None or r['skore']>=60 else '', 'nm':None if newest is None else round(newest)})
# TOP doporučení: jen firmy s detailem recenzí, dobré hodnocení, málo recenzí, pomalé tempo, kontakt, rozumný mix oborů
cand=[]
for r,x in zip(rows,out):
    rv=r.get('rev')
    if not rv: continue
    ms=[months(v['t']) for v in rv if v.get('t')]; recent=sum(1 for m in ms if m<=12)
    web=bool(r['web']) and 'instagram' not in r['web'] and 'facebook' not in r['web']
    if re.search(r'Yves Rocher|MANUFAKTURA|Westfield|Galerie|OC |prodejna|Sephora|Notino|Dr\.? ?Max|Fitness ?Club|Holmes Place|Benu|centrum Chodov|Palladium|Nový Smíchov',x['n'],re.I): continue
    if x['g']>=4.3 and 10<=x['c']<=80 and r['telefon'] and web and 'Praha' in x['a']:
        sc=x['s']+(12 if recent<=1 else 4 if recent==2 else 0)+(5 if x['c']<=40 else 0)
        cand.append((sc,x,recent))
cand.sort(key=lambda t:-t[0]); cnt={}; rank=0
for sc,x,recent in cand:
    if cnt.get(x['o'],0)>=6: continue
    cnt[x['o']]=cnt.get(x['o'],0)+1; rank+=1; x['top']=rank
    x['tw']=f"Doporučuji: hodnocení {str(x['g']).replace('.',',')} je dobré, ale jen {x['c']} recenzí"+(", a ukázkové recenze jsou většinou starší než rok" if recent<=1 else "")+". Má telefon i vlastní web, takže se dá oslovit osobně nebo telefonem."
    if rank>=40: break
out=[x for x in out if x['s']>=40 or x.get('top')]
print('top',rank,cnt)
print(len(out))
html=open('tpl3.html',encoding='utf-8').read().replace('/*DATA*/[]',json.dumps(out,ensure_ascii=False,separators=(',',':')))
open('index.html','w',encoding='utf-8').write(html)
