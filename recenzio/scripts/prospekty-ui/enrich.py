import csv,json,os,re,time,urllib.request
KEY=os.environ['K']
rows=list(csv.DictReader(open('praha.csv',encoding='utf-8'),delimiter=';'))
def sc(r):
    n=int(r['recenzi'] or 0); g=float(r['hodnoceni'] or 0); s=0
    if g>=4.3: s+=30
    elif g>=4.0: s+=15
    if 10<=n<=40: s+=35
    elif 40<n<=100: s+=28
    elif 5<=n<10: s+=15
    elif 100<n<=200: s+=12
    if r['telefon']: s+=10
    if r['web'] and 'instagram' not in r['web'] and 'facebook' not in r['web']: s+=10
    elif r['web']: s+=4
    return s
for r in rows: r['skore']=sc(r)
rows.sort(key=lambda r:-r['skore'])
top=rows[:250]
def det(r):
    body=json.dumps({"textQuery":r['nazev']+' '+r['adresa'],"languageCode":"cs","pageSize":1}).encode()
    req=urllib.request.Request('https://places.googleapis.com/v1/places:searchText',body,{'Content-Type':'application/json','X-Goog-Api-Key':KEY,'X-Goog-FieldMask':'places.displayName,places.googleMapsUri,places.reviews.publishTime,places.reviews.relativePublishTimeDescription,places.reviews.rating,places.editorialSummary,places.primaryTypeDisplayName,places.priceLevel'})
    try:
        j=json.load(urllib.request.urlopen(req,timeout=20))
    except Exception as e:
        return None
    p=(j.get('places') or [None])[0]
    if not p or p.get('displayName',{}).get('text','').strip().lower()!=r['nazev'].strip().lower(): return None
    return p
ok=0
for i,r in enumerate(top):
    p=det(r)
    if p:
        ok+=1
        r['rev']=[{'t':x.get('publishTime'),'rel':x.get('relativePublishTimeDescription'),'r':x.get('rating')} for x in p.get('reviews',[])]
        r['typ']=(p.get('primaryTypeDisplayName') or {}).get('text','')
        r['edit']=(p.get('editorialSummary') or {}).get('text','')
json.dump(rows,open('rows.json','w',encoding='utf-8'),ensure_ascii=False)
print('detail ok',ok,'of',len(top))
