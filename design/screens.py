"""PC 화면 시안을 OpenPencil용 JSX로 만든다.

화면을 고칠 때는 이 파일을 고치고 design/build.sh 를 돌린다.
규칙: 설명 문장을 넣지 않는다. 구현을 드러내는 말을 쓰지 않는다. 본문 17px, 보조 15px 이상.
"""
import json, sys
FONT="Apple SD Gothic Neo"
BG="#FFFFFF"; SIDE="#F4F5F6"; SEL="#E4E7EA"; INK="#1C1F23"; MUTED="#59616B"; LINE="#DADDE1"; BORDER="#7F8791"; DIM="#9EA3A9"
AI={"클로드":"#C2410C","코덱스":"#2563EB","제미나이":"#7C3AED"}
OK="#1F7A4D"; WARN="#8A5300"; WARNBG="#FCEFD2"; OFF="#B4BAC1"
B=17; S2=15; H=19  # 본문, 보조, 소제목
def esc(s): return s.replace("&","&amp;").replace("<","&lt;").replace(">","&gt;")
def P(v): return '"%s"'%v if isinstance(v,str) else "{%s}"%v
def T(s,size=B,weight=400,color=INK):
    return '<Text size={%d} font="%s" weight={%d} color="%s">%s</Text>'%(size,FONT,weight,color,esc(s))
def F(name,*kids,**k):
    return "<Frame name=%s %s>%s</Frame>"%(P(name)," ".join('%s=%s'%(a,P(b)) for a,b in k.items()),"".join(kids))
def dot(c,d=10): return '<Ellipse w={%d} h={%d} bg="%s"/>'%(d,d,c)
def vline(): return F("선",w=1,h="fill",bg=LINE)
def hline(): return F("선",w="fill",h=1,bg=LINE)
def gap(): return F("여백",w="fill",grow=1,h=1)
def btn(label,primary=False,w="hug",h=46,bg=None):
    return F("버튼 "+label,T(label,16,600,BG if primary else INK),w=w,h=h,flex="row",justify="center",items="center",px=18,bg=INK if primary else (bg or BG),stroke=INK if primary else BORDER,rounded=6)
def who(ai,size=B,weight=600,on=True):
    return F("AI "+ai,dot(AI[ai] if on else OFF),T(ai,size,weight,INK if on else MUTED),w="hug",h="hug",flex="row",items="center",gap=8)
def check(on):
    if on: return F("체크",'<svg viewBox="0 0 24 24" size={16}><path d="M5 12.5 L10 17.5 L19 7.5" stroke="#FFFFFF" strokeWidth={3} fill="none"/></svg>',w=22,h=22,flex="row",justify="center",items="center",bg=INK,rounded=4)
    return F("체크",w=22,h=22,bg=BG,stroke=BORDER,rounded=4)
def pick(ai,on): return F("선택 "+ai,check(on),who(ai,B,600,on),w="hug",h="hug",flex="row",items="center",gap=10)
def pencil(name):
    return F(name,'<svg viewBox="0 0 24 24" size={20}><path d="M4 20 L4 16 L15 5 L19 9 L8 20 Z M13 7 L17 11" stroke="%s" strokeWidth={2} fill="none"/></svg>'%INK,w=38,h=38,flex="row",justify="center",items="center",bg=BG,stroke=BORDER,rounded=6)
ICON={"팀장":"M6 21 L6 4 L18 4 L15 8 L18 12 L6 12",
 "설계":"M4 4 H20 V20 H4 Z M4 10 H20 M10 10 V20",
 "만들기":"M14 4 L20 10 L17 13 L11 7 Z M12.5 9.5 L4 18 L6 20 L14.5 11.5",
 "검토":"M10.5 4 A6.5 6.5 0 1 0 10.5 17 A6.5 6.5 0 1 0 10.5 4 Z M15.5 15.5 L20 20"}
def icon(role,size=20,color=MUTED):
    return '<svg viewBox="0 0 24 24" size={%d}><path d="%s" stroke="%s" strokeWidth={2} fill="none"/></svg>'%(size,ICON[role],color)
def rolelabel(role,size=B,weight=400,color=MUTED,isize=20):
    return F("역할표 "+role,icon(role,isize,color),T(role,size,weight,color),w="hug",h="hug",flex="row",items="center",gap=8)
def rolerow(role,ai): return F("역할 "+role,rolelabel(role),who(ai),w="fill",h="hug",flex="row",justify="between",items="center")

G={"plus":"M12 5 V19 M5 12 H19","up":"M12 19 V5 M6 11 L12 5 L18 11","file":"M7 3 H14 L18 7 V21 H7 Z M14 3 V7 H18",
 "image":"M4 5 H20 V19 H4 Z M4 16 L9 11 L13 15 L16 12 L20 16","x":"M6 6 L18 18 M18 6 L6 18"}
def glyph(k,size=20,color=INK,sw=2): return '<svg viewBox="0 0 24 24" size={%d}><path d="%s" stroke="%s" strokeWidth={%d} fill="none"/></svg>'%(size,G[k],color,sw)
def iconbtn(name,k,primary=False,d=40):
    return F(name,glyph(k,20,BG if primary else INK),w=d,h=d,flex="row",justify="center",items="center",bg=INK if primary else BG,stroke=INK if primary else BORDER,rounded=8)
def filechip(name,kind="file"):
    return F("첨부 "+name,glyph(kind,20,MUTED),T(name,S2,600),F("첨부 빼기",glyph("x",16,MUTED),w=24,h=24,flex="row",justify="center",items="center"),w="hug",h=44,flex="row",items="center",gap=8,px=12,bg=SIDE,rounded=8)
def composer(mode):
    chips=[] ; text=T("메시지",B,400,MUTED)
    if mode=="normal": chips=[F("첨부",filechip("메뉴판.jpg","image"),filechip("영업시간.txt"),w="fill",h="hug",flex="row",gap=8)]; text=T("이 메뉴판대로 고쳐줘",B,400,INK)
    if mode=="at": text=T("@영",B,400,INK)
    box=F("입력 상자",*chips,F("글",text,w="fill",h=28,flex="row",items="center"),
        F("아래줄",iconbtn("파일 넣기","plus"),gap(),iconbtn("보내기","up",True),w="fill",h="hug",flex="row",items="center"),
        w="fill",h="hug",flex="col",gap=12,p=14,bg=BG,stroke=BORDER,rounded=12)
    kids=[box]
    if mode=="at":
        def item(n,k,act=False): return F("파일 "+n,glyph(k,20,MUTED),T(n,B,600 if act else 400),w="fill",h=46,flex="row",items="center",gap=10,px=12,bg=SEL if act else BG,rounded=6)
        kids=[F("파일 고르기",item("영업시간.txt","file",True),item("영업 안내.jpg","image"),w=360,h="hug",flex="col",gap=2,p=6,bg=BG,stroke=BORDER,rounded=10),box]
    return F("입력",*kids,w="fill",h="hug",flex="col",gap=8,px=28,py=20)
def screen1(mode="normal"):
    def room(n,sub,act=False):
        return F("방 "+n,T(n,B,600),T(sub,S2,400,MUTED),w="fill",h="hug",flex="col",gap=4,px=14,py=12,bg=SEL if act else SIDE,rounded=6)
    def sub(ai,status,color): return F("AI줄 "+ai,who(ai,B,600,color!=MUTED),T(status,S2,400,color),w="fill",h="hug",flex="row",justify="between",items="center")
    side=F("사이드바",
        F("머리",T("에이전트 오피스",22,700),w="fill",h="hug",flex="row",px=4),
        btn("새 방",False,"fill"),
        F("방 목록",room("가게 홈페이지","코덱스: 영업시간을 넣었어요",True),room("블로그 글","클로드: 초안이에요"),room("여행 계획","어제"),w="fill",h="hug",flex="col",gap=4),
        F("빈칸",w="fill",h="fill",grow=1),
        F("내 AI",F("머리",T("내 AI",S2,600,MUTED),btn("관리",False,"hug",38),w="fill",h="hug",flex="row",justify="between",items="center"),
          sub("클로드","연결됨",OK),sub("코덱스","연결됨",OK),sub("제미나이","연결됨",OK),w="fill",h="hug",flex="col",gap=14,px=4),
        w=300,h="fill",flex="col",gap=24,px=16,py=22,bg=SIDE)
    def mine(text): return F("줄",F("말풍선",T(text,B,400,BG),w="hug",h="hug",px=16,py=12,bg=INK,rounded=14),w="fill",h="hug",flex="row",justify="end")
    def theirs(ai,role,text):
        return F("줄",F("묶음",F("이름",who(ai,S2,600),rolelabel(role,S2,400,MUTED,16),w="hug",h="hug",flex="row",items="center",gap=10),
          F("말풍선",T(text,B,400,INK),w="hug",h="hug",px=16,py=12,bg=SIDE,rounded=14),w="hug",h="hug",flex="col",gap=8),w="fill",h="hug",flex="row",justify="start")
    chat=F("대화",
        F("머리",T("가게 홈페이지",22,700),pencil("주제 바꾸기"),w="fill",h=68,flex="row",items="center",gap=12,px=28),
        hline(),
        F("놓는 곳",F("안",glyph("plus",40,INK,2),T("여기에 놓기",22,700),w="fill",h="fill",flex="col",justify="center",items="center",gap=12,bg=SEL,stroke=INK,rounded=12),w="fill",h="fill",grow=1,p=28) if mode=="drop" else F("메시지",mine("소개 페이지에 영업시간 넣어줘"),
          theirs("클로드","팀장","코덱스에게 맡길게요."),
          theirs("코덱스","만들기","영업시간을 넣었어요."),
          theirs("클로드","팀장","다 됐어요. 인터넷에 올릴까요?"),
          w="fill",h="fill",grow=1,flex="col",gap=22,p=28),
        composer(mode),
        w="fill",grow=1,h="fill",flex="col",bg=BG)
    right=F("오른쪽",
        F("역할",F("머리",T("역할",H,700),btn("바꾸기",False,"hug",38),w="fill",h="hug",flex="row",justify="between",items="center"),
          rolerow("팀장","클로드"),rolerow("설계","클로드"),rolerow("만들기","코덱스"),rolerow("검토","클로드"),w="fill",h="hug",flex="col",gap=16),
        hline(),
        F("확인 카드",T("인터넷에 올릴까요?",H,700),T("누구나 볼 수 있게 공개됩니다.",S2,400,INK),
            F("버튼줄",btn("올리기",True,"fill"),btn("나중에",False,"hug",46,WARNBG),w="fill",h="hug",flex="row",gap=8),
            w="fill",h="hug",flex="col",gap=12,p=18,bg=WARNBG,rounded=8),
        w=340,h="fill",flex="col",gap=24,px=22,py=22,bg=BG)
    return F({"normal":"01 대화 (메인)","at":"05 파일 고르기","drop":"06 파일 끌어다 놓기"}[mode],side,vline(),chat,vline(),right,w=1440,h=900,flex="row",bg=BG)

def field(label,value,action=None):
    kids=[F("칸",T(value,B,400),w="fill",grow=1,h=50,flex="row",items="center",px=14,bg=BG,stroke=BORDER,rounded=6)]
    if action: kids.append(btn(action,False,"hug",50))
    return F("입력 "+label,T(label,S2,600),F("줄",*kids,w="fill",h="hug",flex="row",gap=8),w="fill",h="hug",flex="col",gap=8)

def screen2():
    roles=F("역할",F("머리",T("역할",S2,600),btn("바꾸기",False,"hug",38),w="fill",h="hug",flex="row",justify="between",items="center"),
        F("표",rolerow("팀장","클로드"),rolerow("설계","클로드"),rolerow("만들기","코덱스"),rolerow("검토","클로드"),w="fill",h="hug",flex="col",gap=16,p=18,bg=SIDE,rounded=8),
        w="fill",h="hug",flex="col",gap=8)
    ais=F("AI",T("AI",S2,600),F("줄",pick("클로드",True),pick("코덱스",True),pick("제미나이",False),w="fill",h="hug",flex="row",gap=32,items="center"),w="fill",h="hug",flex="col",gap=12)
    modal=F("새 방",T("새 방",26,700),field("주제","가게 홈페이지"),field("폴더","가게 홈페이지","바꾸기"),ais,roles,
        F("버튼줄",btn("취소",False),btn("만들기",True),w="fill",h="hug",flex="row",justify="end",gap=8),
        w=620,h="hug",flex="col",gap=24,p=32,bg=BG,rounded=10)
    return F("02 방 만들기",modal,w=1440,h=900,flex="col",justify="center",items="center",bg=DIM)

def screen3():
    cols=["클로드","코덱스","제미나이"]; on={"클로드":True,"코덱스":True,"제미나이":False}; CW=160
    def cell(ai,sel):
        if not on[ai]: inner='<Ellipse w={24} h={24} bg="%s" stroke="%s"/>'%(SIDE,LINE)
        elif sel: inner=F("선택",'<Ellipse w={10} h={10} bg="#FFFFFF"/>',w=24,h=24,flex="row",justify="center",items="center",bg=AI[ai],rounded=12)
        else: inner='<Ellipse w={24} h={24} bg="%s" stroke="%s"/>'%(BG,BORDER)
        return F("칸 "+ai,inner,w=CW,h=64,flex="row",justify="center",items="center")
    def colhead(a):
        return F("열 "+a,pick(a,on[a]),w=CW,h=48,flex="row",justify="center",items="center")
    head=F("머리줄",gap(),*[colhead(a) for a in cols],w="fill",h="hug",flex="row",items="center")
    def row(role,pick): return F("행 "+role,F("역할",rolelabel(role,H,700,INK,22),w="fill",grow=1,h="fill",flex="row",items="center"),*[cell(a,a==pick) for a in cols],w="fill",h=64,flex="row",items="center")
    rows=[]
    for r in [("팀장","클로드"),("설계","클로드"),("만들기","코덱스"),("검토","코덱스")]: rows+=[hline(),row(*r)]
    notice=F("알림",T("만들기와 검토가 같은 AI입니다",B,600,INK),gap(),btn("검토를 클로드로 변경",False,"hug",42,WARNBG),w="fill",h="hug",flex="row",items="center",gap=12,px=18,py=12,bg=WARNBG,rounded=8)
    modal=F("역할",T("역할",26,700),
        F("표",head,*rows,hline(),w="fill",h="hug",flex="col"),
        notice,
        F("버튼줄",btn("추천으로",False),gap(),btn("취소",False),btn("저장",True),w="fill",h="hug",flex="row",gap=8,items="center"),
        w=780,h="hug",flex="col",gap=22,p=32,bg=BG,rounded=10)
    return F("03 역할 바꾸기",modal,w=1440,h=900,flex="col",justify="center",items="center",bg=DIM)

def screen4():
    def row(ai,status,color,action,on=True):
        kids=[who(ai,20,700,on),gap(),T(status,B,600,color)]
        if action: kids.append(btn(action,False,"hug",46))
        return F("AI줄 "+ai,*kids,w="fill",h=80,flex="row",items="center",gap=16)
    panel=F("AI 연결",T("AI 연결",26,700),
        F("목록",hline(),row("클로드","연결됨",OK,None),hline(),row("코덱스","로그인 필요",WARN,"로그인"),hline(),row("제미나이","설치 필요",MUTED,"설치",False),hline(),w="fill",h="hug",flex="col"),
        F("아래",btn("다시 찾기",False),gap(),btn("시작",True,"hug",46),w="fill",h="hug",flex="row",items="center"),
        w=640,h="hug",flex="col",gap=22,p=32,bg=BG,rounded=10)
    return F("04 AI 연결",panel,w=1440,h=900,flex="col",justify="center",items="center",bg=SIDE)

for i,(fn,x) in enumerate([(screen4,0),(screen1,1540),(screen2,3080),(screen3,4620),(lambda:screen1("at"),6160),(lambda:screen1("drop"),7700)]):
    json.dump({"jsx":fn(),"x":x,"y":0},open(sys.argv[1]+"/v3_%d.json"%(i+1),"w"),ensure_ascii=False)
