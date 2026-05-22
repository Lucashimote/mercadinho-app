"""
MercadinhoApp — Backend principal
Suporta SQLite (local) e PostgreSQL (nuvem).
Banco selecionado via DATABASE_URL.
"""
from flask import Flask, render_template, request, jsonify, session, redirect, send_from_directory
from flask_cors import CORS
import os, uuid, datetime, hashlib, secrets, requests as http_req

import logging
logging.basicConfig(level=logging.INFO)
logger = logging.getLogger(__name__)

app = Flask(__name__)
# SECRET_KEY — usa variável de ambiente ou gera um padrão estável
app.secret_key = os.environ.get("SECRET_KEY", "mercadinho-chave-padrao-2024-altere-em-producao")

app.config["SESSION_COOKIE_SAMESITE"] = "Lax"
app.config["SESSION_COOKIE_SECURE"] = False   # Render já garante HTTPS externamente
app.config["SESSION_COOKIE_HTTPONLY"] = True
app.config["PERMANENT_SESSION_LIFETIME"] = 86400 * 30  # 30 dias
CORS(app)

UPLOAD_FOLDER = "static/uploads"
os.makedirs(UPLOAD_FOLDER, exist_ok=True)
STONE_LOCAL_URL = os.environ.get("STONE_SDK_URL","http://localhost:8080")
_db_url = os.environ.get("DATABASE_URL","")
# Railway e Render fornecem "postgres://" mas psycopg2 exige "postgresql://"
DATABASE_URL = _db_url.replace("postgres://", "postgresql://", 1) if _db_url else ""

# ---------------------------------------------------------------------------
# Camada de banco — SQLite ou PostgreSQL
# ---------------------------------------------------------------------------
def get_conn():
    if DATABASE_URL and DATABASE_URL.startswith("postgresql"):
        import psycopg2, psycopg2.extras
        # SSL: externo=require, interno Railway (.railway.internal)=disable
        if "railway.internal" in DATABASE_URL or "localhost" in DATABASE_URL:
            conn = psycopg2.connect(DATABASE_URL, sslmode="disable")
        else:
            conn = psycopg2.connect(DATABASE_URL, sslmode="require")
        return conn, True
    import sqlite3
    conn = sqlite3.connect(os.environ.get("DB_PATH","mercadinho.db"))
    conn.row_factory = sqlite3.Row
    return conn, False

def _adapt_sql(sql, is_pg):
    if not is_pg:
        return sql
    sql = sql.replace("?", "%s")
    sql = sql.replace("INTEGER PRIMARY KEY AUTOINCREMENT","SERIAL PRIMARY KEY")
    sql = sql.replace("datetime('now','localtime')","NOW()")
    sql = sql.replace("TEXT DEFAULT (datetime('now','localtime'))","TIMESTAMPTZ DEFAULT NOW()")
    # INSERT OR IGNORE → INSERT ... ON CONFLICT DO NOTHING
    sql = sql.replace("INSERT OR IGNORE INTO configuracoes VALUES (%s,%s)",
                      "INSERT INTO configuracoes VALUES (%s,%s) ON CONFLICT (chave) DO NOTHING")
    sql = sql.replace("INSERT OR IGNORE INTO usuarios","INSERT INTO usuarios")
    # INSERT OR REPLACE → upsert (handled per-query via ON CONFLICT DO UPDATE)
    sql = sql.replace("INSERT OR REPLACE INTO configuracoes VALUES (%s,%s)",
                      "INSERT INTO configuracoes (chave,valor) VALUES (%s,%s) ON CONFLICT (chave) DO UPDATE SET valor=EXCLUDED.valor")
    sql = sql.replace("INSERT OR REPLACE INTO configuracoes VALUES ('logo_path','')",
                      "INSERT INTO configuracoes (chave,valor) VALUES ('logo_path','') ON CONFLICT (chave) DO UPDATE SET valor=''")
    sql = sql.replace("INSERT OR REPLACE INTO configuracoes VALUES ('totem_logo_path','')",
                      "INSERT INTO configuracoes (chave,valor) VALUES ('totem_logo_path','') ON CONFLICT (chave) DO UPDATE SET valor=''")
    sql = sql.replace("INSERT OR REPLACE INTO configuracoes VALUES ('totem_bg_path','')",
                      "INSERT INTO configuracoes (chave,valor) VALUES ('totem_bg_path','') ON CONFLICT (chave) DO UPDATE SET valor=''")
    return sql

def query(sql, params=(), fetchone=False, fetchall=False, commit=False):
    conn, is_pg = get_conn()
    try:
        if is_pg:
            import psycopg2.extras
            cur = conn.cursor(cursor_factory=psycopg2.extras.RealDictCursor)
        else:
            cur = conn.cursor()
        adapted = _adapt_sql(sql, is_pg)
        cur.execute(adapted, params)
        result = None
        if fetchone:
            row = cur.fetchone()
            result = dict(row) if row else None
        elif fetchall:
            rows = cur.fetchall()
            result = [dict(r) for r in rows]
        if commit:
            conn.commit()
        if not fetchone and not fetchall:
            result = cur.lastrowid if not is_pg else None
        return result
    except Exception as e:
        logger.exception("Erro SQL: %s | params: %s | erro: %s", sql[:80], params, str(e))
        raise
    finally:
        conn.close()

def insert_returning(sql, params):
    """INSERT retornando o ID — compatível com SQLite e Postgres."""
    conn, is_pg = get_conn()
    try:
        if is_pg:
            import psycopg2.extras
            cur = conn.cursor(cursor_factory=psycopg2.extras.RealDictCursor)
            sql_pg = _adapt_sql(sql, True) + " RETURNING id"
            cur.execute(sql_pg, params)
            row = cur.fetchone()
            vid = row["id"] if row else None
        else:
            cur = conn.cursor()
            cur.execute(_adapt_sql(sql, False), params)
            vid = cur.lastrowid
        conn.commit()
        return vid
    finally:
        conn.close()

def exec_many(statements):
    """Executa lista de (sql, params) em sequência."""
    conn, is_pg = get_conn()
    try:
        cur = conn.cursor()
        for sql, params in statements:
            try:
                cur.execute(_adapt_sql(sql, is_pg), params)
            except Exception as e:
                logger.warning("exec_many ignorou erro: %s", str(e)[:100])
        conn.commit()
    finally:
        conn.close()

def hash_senha(s):
    return hashlib.sha256(s.encode()).hexdigest()

def cfg(chave):
    r = query("SELECT valor FROM configuracoes WHERE chave=?", (chave,), fetchone=True)
    return r["valor"] if r else ""

def init_db():
    stmts = [
        ("""CREATE TABLE IF NOT EXISTS usuarios (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            nome TEXT NOT NULL,
            login TEXT UNIQUE NOT NULL,
            senha_hash TEXT NOT NULL,
            perfil TEXT NOT NULL DEFAULT 'repositor',
            ativo INTEGER DEFAULT 1,
            criado_em TEXT DEFAULT (datetime('now','localtime')))""", ()),
        ("""CREATE TABLE IF NOT EXISTS produtos (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            nome TEXT NOT NULL, categoria TEXT DEFAULT 'Geral',
            preco_venda REAL NOT NULL, preco_custo REAL DEFAULT 0,
            codigo_barras TEXT, estoque INTEGER DEFAULT 0,
            estoque_minimo INTEGER DEFAULT 10, estoque_maximo INTEGER DEFAULT 100,
            ativo INTEGER DEFAULT 1,
            criado_em TEXT DEFAULT (datetime('now','localtime')))""", ()),
        ("""CREATE TABLE IF NOT EXISTS vendas (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            total REAL NOT NULL, pagamento TEXT NOT NULL,
            status TEXT DEFAULT 'pendente',
            referencia_stone TEXT, referencia_pix TEXT,
            criado_em TEXT DEFAULT (datetime('now','localtime')))""", ()),
        ("""CREATE TABLE IF NOT EXISTS itens_venda (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            venda_id INTEGER, produto_id INTEGER,
            nome_produto TEXT, quantidade INTEGER, preco_unitario REAL,
            FOREIGN KEY(venda_id) REFERENCES vendas(id),
            FOREIGN KEY(produto_id) REFERENCES produtos(id))""", ()),
        ("CREATE TABLE IF NOT EXISTS configuracoes (chave TEXT PRIMARY KEY, valor TEXT)", ()),
    ]
    exec_many(stmts)
    # Config padrão
    defaults = [
        ("nome_mercadinho","Meu Mercadinho"),("pix_chave",""),("pix_tipo","email"),
        ("stone_stone_code",""),("stone_serial",""),("alerta_email",""),
        ("alerta_whatsapp",""),("totem_timeout","120"),("totem_msg","Autoatendimento 24h"),
        ("totem_cor","#1D9E75"),("totem_cor_texto","#ffffff"),
        ("logo_path",""),("totem_logo_path",""),("totem_bg_path",""),
    ]
    exec_many([("INSERT OR IGNORE INTO configuracoes VALUES (?,?)", d) for d in defaults])
    # Admin padrão
    existe = query("SELECT id FROM usuarios WHERE login=?", ("admin",), fetchone=True)
    if not existe:
        query("INSERT INTO usuarios (nome,login,senha_hash,perfil) VALUES (?,?,?,?)",
              ("Administrador","admin",hash_senha("admin123"),"administrador"), commit=True)

# ---------------------------------------------------------------------------
# Auth
# ---------------------------------------------------------------------------
def usuario_logado():
    uid = session.get("user_id")
    if not uid: return None
    return query("SELECT * FROM usuarios WHERE id=? AND ativo=1", (uid,), fetchone=True)

def requer_login(f):
    from functools import wraps
    @wraps(f)
    def d(*a, **kw):
        if not usuario_logado():
            return (jsonify({"erro":"Não autenticado"}),401) if request.is_json else redirect("/login")
        return f(*a,**kw)
    return d

def requer_admin(f):
    from functools import wraps
    @wraps(f)
    def d(*a, **kw):
        u = usuario_logado()
        if not u: return jsonify({"erro":"Não autenticado"}),401
        if u["perfil"] != "administrador": return jsonify({"erro":"Sem permissão"}),403
        return f(*a,**kw)
    return d

# ---------------------------------------------------------------------------
# Páginas
# ---------------------------------------------------------------------------
@app.route("/")
def index():
    return redirect("/login") if not usuario_logado() else render_template("index.html")

@app.route("/admin")
def admin():
    return redirect("/login") if not usuario_logado() else render_template("index.html")

@app.route("/totem")
def totem():
    return render_template("totem.html")

@app.route("/login")
def login_page():
    return render_template("login.html")

@app.route("/static/uploads/<path:filename>")
def uploaded_file(filename):
    return send_from_directory(UPLOAD_FOLDER, filename)

@app.route("/healthz")
def healthz():
    """Healthcheck — SEMPRE retorna 200. Nunca falha, nunca trava."""
    return '{"ok":true}', 200, {'Content-Type': 'application/json'}

@app.route("/diagnostico")
def diagnostico():
    """Diagnóstico completo do banco — acesse /diagnostico para ver detalhes."""
    info = {
        "ok": False,
        "db_tipo": "postgres" if DATABASE_URL else "sqlite",
        "db_url_definida": bool(DATABASE_URL),
        "secret_key_definida": bool(os.environ.get("SECRET_KEY")),
        "erros": []
    }
    try:
        query("SELECT 1 as x", fetchone=True)
        info["db_conectado"] = True
    except Exception as e:
        info["db_conectado"] = False
        info["erros"].append(f"Banco: {str(e)[:200]}")

    try:
        r = query("SELECT COUNT(*) as c FROM usuarios", fetchone=True)
        info["tabela_usuarios"] = True
        info["total_usuarios"] = r["c"] if r else 0
    except Exception as e:
        info["tabela_usuarios"] = False
        info["erros"].append(f"Tabela usuarios: {str(e)[:200]}")

    try:
        query("SELECT COUNT(*) as c FROM configuracoes", fetchone=True)
        info["tabela_config"] = True
    except Exception as e:
        info["tabela_config"] = False
        info["erros"].append(f"Tabela config: {str(e)[:200]}")

    info["ok"] = len(info["erros"]) == 0
    return jsonify(info), 200 if info["ok"] else 500

# ---------------------------------------------------------------------------
# Auth API
# ---------------------------------------------------------------------------
@app.route("/api/auth/login", methods=["POST"])
def api_login():
    try:
        d = request.json or {}
        login_val = d.get("login","").strip()
        senha_val = d.get("senha","")
        if not login_val or not senha_val:
            return jsonify({"erro":"Preencha login e senha"}), 400
        u = query(
            "SELECT * FROM usuarios WHERE login=? AND senha_hash=? AND ativo=1",
            (login_val, hash_senha(senha_val)), fetchone=True
        )
        if not u:
            return jsonify({"erro":"Login ou senha incorretos"}), 401
        session.clear()
        session["user_id"] = u["id"]
        session.permanent = True
        logger.info("Login OK: %s (%s)", u["nome"], u["perfil"])
        return jsonify({"ok":True,"nome":u["nome"],"perfil":u["perfil"]})
    except Exception as e:
        logger.exception("Erro no login: %s", str(e))
        return jsonify({"erro": f"Erro interno ao fazer login: {str(e)[:100]}"}), 500

@app.route("/api/auth/logout", methods=["POST"])
def api_logout():
    session.clear(); return jsonify({"ok":True})

@app.route("/api/auth/me")
def api_me():
    u = usuario_logado()
    if not u: return jsonify({"logado":False})
    return jsonify({"logado":True,"nome":u["nome"],"perfil":u["perfil"],"id":u["id"]})

# ---------------------------------------------------------------------------
# Usuários
# ---------------------------------------------------------------------------
@app.route("/api/usuarios", methods=["GET"])
@requer_admin
def listar_usuarios():
    return jsonify(query("SELECT id,nome,login,perfil,ativo,criado_em FROM usuarios ORDER BY nome",fetchall=True) or [])

@app.route("/api/usuarios", methods=["POST"])
@requer_admin
def criar_usuario():
    d = request.json
    if not all([d.get("login"),d.get("senha"),d.get("nome")]):
        return jsonify({"erro":"Nome, login e senha são obrigatórios"}),400
    perfil = d.get("perfil","repositor")
    if perfil not in ("administrador","repositor"):
        return jsonify({"erro":"Perfil inválido"}),400
    try:
        query("INSERT INTO usuarios (nome,login,senha_hash,perfil) VALUES (?,?,?,?)",
              (d["nome"].strip(),d["login"].strip(),hash_senha(d["senha"]),perfil),commit=True)
        return jsonify({"ok":True})
    except Exception:
        return jsonify({"erro":"Login já existe"}),409

@app.route("/api/usuarios/<int:uid>", methods=["PUT"])
@requer_admin
def atualizar_usuario(uid):
    d = request.json
    if d.get("ativo")==0 or d.get("perfil")=="repositor":
        admins = query("SELECT COUNT(*) as c FROM usuarios WHERE perfil='administrador' AND ativo=1 AND id!=?",(uid,),fetchone=True)
        if admins and int(admins.get("c",0))==0:
            return jsonify({"erro":"Deve existir pelo menos um administrador ativo"}),400
    updates,params=[],[]
    for campo in ("nome","perfil","ativo"):
        if campo in d: updates.append(f"{campo}=?"); params.append(d[campo])
    if d.get("senha"):
        updates.append("senha_hash=?"); params.append(hash_senha(d["senha"]))
    if updates:
        params.append(uid)
        query(f"UPDATE usuarios SET {', '.join(updates)} WHERE id=?",params,commit=True)
    return jsonify({"ok":True})

@app.route("/api/usuarios/<int:uid>", methods=["DELETE"])
@requer_admin
def excluir_usuario(uid):
    u = usuario_logado()
    if u["id"]==uid: return jsonify({"erro":"Não pode excluir sua própria conta"}),400
    query("UPDATE usuarios SET ativo=0 WHERE id=?",(uid,),commit=True)
    return jsonify({"ok":True})

@app.route("/api/usuarios/trocar-senha", methods=["POST"])
@requer_login
def trocar_senha():
    d = request.json; u = usuario_logado()
    ok = query("SELECT id FROM usuarios WHERE id=? AND senha_hash=?",(u["id"],hash_senha(d.get("senha_atual",""))),fetchone=True)
    if not ok: return jsonify({"erro":"Senha atual incorreta"}),400
    nova = d.get("nova_senha","").strip()
    if len(nova)<4: return jsonify({"erro":"Mínimo 4 caracteres"}),400
    query("UPDATE usuarios SET senha_hash=? WHERE id=?",(hash_senha(nova),u["id"]),commit=True)
    return jsonify({"ok":True})

# ---------------------------------------------------------------------------
# Uploads
# ---------------------------------------------------------------------------
def _upload_asset(campo, prefixo, cfg_key, max_mb=2, exts=(".png",".jpg",".jpeg",".svg",".webp")):
    if campo not in request.files: return jsonify({"erro":"Nenhum arquivo"}),400
    f = request.files[campo]
    ext = os.path.splitext(f.filename)[1].lower()
    if ext not in exts: return jsonify({"erro":f"Use: {', '.join(exts)}"}),400
    f.seek(0,2); size=f.tell(); f.seek(0)
    if size > max_mb*1024*1024: return jsonify({"erro":f"Máximo {max_mb}MB"}),400
    for old in os.listdir(UPLOAD_FOLDER):
        if old.startswith(prefixo+"."): os.remove(os.path.join(UPLOAD_FOLDER,old))
    fn = prefixo+ext; f.save(os.path.join(UPLOAD_FOLDER,fn))
    url = "/static/uploads/"+fn
    query("INSERT OR REPLACE INTO configuracoes VALUES (?,?)",(cfg_key,url),commit=True)
    return jsonify({"ok":True,"url":url})

@app.route("/api/logo",methods=["POST"])
@requer_admin
def upload_logo(): return _upload_asset("logo","logo","logo_path")

@app.route("/api/logo",methods=["DELETE"])
@requer_admin
def remover_logo():
    for f in os.listdir(UPLOAD_FOLDER):
        if f.startswith("logo."): os.remove(os.path.join(UPLOAD_FOLDER,f))
    query("INSERT OR REPLACE INTO configuracoes VALUES ('logo_path','')",commit=True)
    return jsonify({"ok":True})

@app.route("/api/totem/logo",methods=["POST"])
@requer_admin
def upload_totem_logo(): return _upload_asset("logo","totem_logo","totem_logo_path")

@app.route("/api/totem/logo",methods=["DELETE"])
@requer_admin
def remover_totem_logo():
    for f in os.listdir(UPLOAD_FOLDER):
        if f.startswith("totem_logo."): os.remove(os.path.join(UPLOAD_FOLDER,f))
    query("INSERT OR REPLACE INTO configuracoes VALUES ('totem_logo_path','')",commit=True)
    return jsonify({"ok":True})

@app.route("/api/totem/bg",methods=["POST"])
@requer_admin
def upload_totem_bg(): return _upload_asset("bg","totem_bg","totem_bg_path",max_mb=5,exts=(".jpg",".jpeg",".png",".webp"))

@app.route("/api/totem/bg",methods=["DELETE"])
@requer_admin
def remover_totem_bg():
    for f in os.listdir(UPLOAD_FOLDER):
        if f.startswith("totem_bg."): os.remove(os.path.join(UPLOAD_FOLDER,f))
    query("INSERT OR REPLACE INTO configuracoes VALUES ('totem_bg_path','')",commit=True)
    return jsonify({"ok":True})

# ---------------------------------------------------------------------------
# Produtos
# ---------------------------------------------------------------------------
@app.route("/api/produtos",methods=["GET"])
@requer_login
def listar_produtos():
    return jsonify(query("SELECT * FROM produtos WHERE ativo=1 ORDER BY nome",fetchall=True) or [])

@app.route("/api/produtos/barcode/<codigo>")
def buscar_barcode(codigo):
    r = query("SELECT * FROM produtos WHERE codigo_barras=? AND ativo=1",(codigo,),fetchone=True)
    return jsonify(r) if r else (jsonify({"erro":"Não encontrado"}),404)

@app.route("/api/produtos",methods=["POST"])
@requer_admin
def criar_produto():
    d = request.json
    query("INSERT INTO produtos (nome,categoria,preco_venda,preco_custo,codigo_barras,estoque,estoque_minimo,estoque_maximo) VALUES (?,?,?,?,?,?,?,?)",
          (d["nome"],d.get("categoria","Geral"),d["preco_venda"],d.get("preco_custo",0),
           d.get("codigo_barras",""),d.get("estoque",0),d.get("estoque_minimo",10),d.get("estoque_maximo",100)),commit=True)
    return jsonify({"ok":True})

@app.route("/api/produtos/<int:pid>",methods=["PUT"])
@requer_admin
def atualizar_produto(pid):
    d = request.json
    query("UPDATE produtos SET nome=?,categoria=?,preco_venda=?,preco_custo=?,codigo_barras=?,estoque_minimo=?,estoque_maximo=? WHERE id=?",
          (d["nome"],d["categoria"],d["preco_venda"],d["preco_custo"],d.get("codigo_barras",""),d["estoque_minimo"],d["estoque_maximo"],pid),commit=True)
    return jsonify({"ok":True})

@app.route("/api/produtos/<int:pid>",methods=["DELETE"])
@requer_admin
def excluir_produto(pid):
    query("UPDATE produtos SET ativo=0 WHERE id=?",(pid,),commit=True)
    return jsonify({"ok":True})

@app.route("/api/estoque/<int:pid>",methods=["POST"])
@requer_login
def ajustar_estoque(pid):
    d = request.json; qtd = int(d["quantidade"]); u = usuario_logado()
    if u["perfil"]=="repositor" and qtd<0: return jsonify({"erro":"Repositor só adiciona estoque"}),403
    query("UPDATE produtos SET estoque=MAX(0,estoque+?) WHERE id=?",(qtd,pid),commit=True)
    r = query("SELECT estoque FROM produtos WHERE id=?",(pid,),fetchone=True)
    return jsonify({"estoque":r["estoque"]})

# ---------------------------------------------------------------------------
# Vendas
# ---------------------------------------------------------------------------
@app.route("/api/vendas",methods=["POST"])
def registrar_venda():
    d = request.json; itens = d.get("itens",[])
    total = sum(i["preco_unitario"]*i["quantidade"] for i in itens)
    vid = insert_returning("INSERT INTO vendas (total,pagamento,status) VALUES (?,?,?)",(total,d["pagamento"],"concluida"))
    for i in itens:
        query("INSERT INTO itens_venda (venda_id,produto_id,nome_produto,quantidade,preco_unitario) VALUES (?,?,?,?,?)",
              (vid,i["produto_id"],i["nome_produto"],i["quantidade"],i["preco_unitario"]),commit=True)
        query("UPDATE produtos SET estoque=MAX(0,estoque-?) WHERE id=?",(i["quantidade"],i["produto_id"]),commit=True)
    return jsonify({"ok":True,"venda_id":vid,"total":total})

# ---------------------------------------------------------------------------
# Stone
# ---------------------------------------------------------------------------
@app.route("/api/stone/status")
def stone_status():
    try:
        r = http_req.get(f"{STONE_LOCAL_URL}/api/v1/terminal/status",timeout=2)
        return jsonify({"online":True,"dados":r.json()})
    except Exception:
        return jsonify({"online":False})

@app.route("/api/stone/cobrar",methods=["POST"])
def stone_cobrar():
    d = request.json; centavos = int(round(float(d["valor"])*100))
    stone_code = cfg("stone_stone_code")
    if not stone_code:
        return jsonify({"ok":True,"modo":"demo","atk":"DEMO_"+uuid.uuid4().hex[:8].upper()})
    try:
        r = http_req.post(f"{STONE_LOCAL_URL}/api/v1/transactions",
            json={"amount":centavos,"payment_type":d.get("tipo","credit"),"installments":1,"stone_code":stone_code},timeout=120)
        resp = r.json()
        if resp.get("status") in ("approved","captured"):
            return jsonify({"ok":True,"atk":resp.get("acquirer_transaction_key","")})
        return jsonify({"ok":False,"mensagem":resp.get("response_description","Recusado")})
    except http_req.exceptions.ConnectionError:
        return jsonify({"ok":False,"mensagem":"SDK Stone não encontrado (porta 8080)"}),503
    except Exception as e:
        return jsonify({"ok":False,"mensagem":str(e)}),500

@app.route("/api/stone/cancelar",methods=["POST"])
def stone_cancelar():
    try: http_req.delete(f"{STONE_LOCAL_URL}/api/v1/transactions/current",timeout=5)
    except Exception: pass
    return jsonify({"ok":True})

# ---------------------------------------------------------------------------
# Pix
# ---------------------------------------------------------------------------
@app.route("/api/pix/gerar",methods=["POST"])
def gerar_pix():
    d = request.json; valor = float(d.get("valor",0))
    chave = cfg("pix_chave"); nome = cfg("nome_mercadinho") or "Mercadinho"
    if not chave: return jsonify({"erro":"Chave Pix não configurada"}),400
    def tlv(t,v): return f"{t}{len(v):02d}{v}"
    ma = tlv("00","BR.GOV.BCB.PIX")+tlv("01",chave)
    payload = tlv("00","01")+tlv("26",ma)+"52040000"+"5303986"+tlv("54",f"{valor:.2f}")+"5802BR"+tlv("59",nome[:25])+tlv("60","SAO PAULO")+tlv("62",tlv("05","***"))
    poly,crc = 0x1021,0xFFFF
    for b in (payload+"6304").encode():
        crc ^= b<<8
        for _ in range(8): crc=((crc<<1)^poly) if crc&0x8000 else crc<<1
        crc &= 0xFFFF
    return jsonify({"payload":payload+"6304"+format(crc,"04X"),"chave":chave,"valor":valor})

# ---------------------------------------------------------------------------
# Relatórios
# ---------------------------------------------------------------------------
@app.route("/api/relatorios/dashboard")
@requer_login
def dashboard():
    hoje = datetime.date.today().isoformat()
    vh = query("SELECT COUNT(*) as qtd,COALESCE(SUM(total),0) as receita FROM vendas WHERE date(criado_em)=? AND status='concluida'",(hoje,),fetchone=True)
    pp = query("SELECT pagamento,COUNT(*) as qtd,SUM(total) as total FROM vendas WHERE date(criado_em)=? AND status='concluida' GROUP BY pagamento",(hoje,),fetchall=True)
    ae = query("SELECT COUNT(*) as qtd FROM produtos WHERE estoque<=estoque_minimo AND ativo=1",fetchone=True)
    ul = query("SELECT strftime('%H:%M',criado_em) as hora,total,pagamento FROM vendas WHERE status='concluida' ORDER BY criado_em DESC LIMIT 10",fetchall=True)
    tp = query("""SELECT p.nome,SUM(iv.quantidade) as qtd_vendida,SUM(iv.quantidade*iv.preco_unitario) as receita,p.estoque
                  FROM itens_venda iv JOIN produtos p ON p.id=iv.produto_id JOIN vendas v ON v.id=iv.venda_id
                  WHERE date(v.criado_em)=? AND v.status='concluida' GROUP BY p.id ORDER BY qtd_vendida DESC LIMIT 5""",(hoje,),fetchall=True)
    ph = query("SELECT strftime('%H',criado_em) as hora,SUM(total) as total FROM vendas WHERE date(criado_em)=? AND status='concluida' GROUP BY hora ORDER BY hora",(hoje,),fetchall=True)
    ticket = (vh["receita"]/vh["qtd"]) if vh and vh["qtd"] else 0
    return jsonify({"vendas_hoje":vh,"ticket_medio":round(ticket,2),"alertas_estoque":ae["qtd"] if ae else 0,
                    "por_pagamento":pp or [],"ultimas_vendas":ul or [],"top_produtos":tp or [],"por_hora":ph or []})

@app.route("/api/relatorios/periodo")
@requer_admin
def relatorio_periodo():
    dias = int(request.args.get("dias",7))
    inicio = (datetime.date.today()-datetime.timedelta(days=dias)).isoformat()
    pd_ = query("""SELECT date(criado_em) as dia,COUNT(*) as transacoes,SUM(total) as receita,
                   SUM(CASE WHEN pagamento='pix' THEN total ELSE 0 END) as pix,
                   SUM(CASE WHEN pagamento='stone' THEN total ELSE 0 END) as stone
                   FROM vendas WHERE date(criado_em)>=? AND status='concluida' GROUP BY dia ORDER BY dia""",(inicio,),fetchall=True)
    pc = query("""SELECT p.categoria,SUM(iv.quantidade*iv.preco_unitario) as receita
                  FROM itens_venda iv JOIN produtos p ON p.id=iv.produto_id JOIN vendas v ON v.id=iv.venda_id
                  WHERE date(v.criado_em)>=? AND v.status='concluida' GROUP BY p.categoria ORDER BY receita DESC""",(inicio,),fetchall=True)
    tot = query("SELECT COUNT(*) as transacoes,COALESCE(SUM(total),0) as receita,COALESCE(AVG(total),0) as ticket_medio FROM vendas WHERE date(criado_em)>=? AND status='concluida'",(inicio,),fetchone=True)
    return jsonify({"por_dia":pd_ or [],"por_categoria":pc or [],"totais":tot or {}})

@app.route("/api/relatorios/mais-vendidos")
@requer_login
def mais_vendidos():
    dias = int(request.args.get("dias", 30))
    inicio = request.args.get("inicio",
        (datetime.date.today() - datetime.timedelta(days=dias)).isoformat())
    rows = query("""
        SELECT p.nome, p.categoria,
               SUM(iv.quantidade) as qtd_vendida,
               SUM(iv.quantidade * iv.preco_unitario) as receita
        FROM itens_venda iv
        JOIN produtos p ON p.id = iv.produto_id
        JOIN vendas v ON v.id = iv.venda_id
        WHERE date(v.criado_em) >= ? AND v.status = 'concluida'
        GROUP BY p.id, p.nome, p.categoria
        ORDER BY qtd_vendida DESC
        LIMIT 20
    """, (inicio,), fetchall=True)
    return jsonify(rows or [])

@app.route("/api/estoque/alertas")
@requer_login
def alertas_estoque():
    return jsonify(query("SELECT * FROM produtos WHERE estoque<=estoque_minimo AND ativo=1 ORDER BY estoque ASC",fetchall=True) or [])

@app.route("/api/config/publico")
def get_config_publico():
    """Campos públicos usados na tela de login e totem (sem autenticação)."""
    campos = {"nome_mercadinho","logo_path","totem_logo_path","totem_bg_path",
              "totem_cor","totem_cor_texto","totem_msg","totem_timeout"}
    rows = query("SELECT chave,valor FROM configuracoes", fetchall=True) or []
    return jsonify({r["chave"]: r["valor"] for r in rows if r["chave"] in campos})

@app.route("/api/config",methods=["GET"])
@requer_login
def get_config():
    rows = query("SELECT chave,valor FROM configuracoes",fetchall=True) or []
    return jsonify({r["chave"]:r["valor"] for r in rows})

@app.route("/api/config",methods=["POST"])
@requer_admin
def set_config():
    for chave,valor in request.json.items():
        query("INSERT OR REPLACE INTO configuracoes VALUES (?,?)",(chave,valor),commit=True)
    return jsonify({"ok":True})

# ---------------------------------------------------------------------------
# Inicializar banco DEPOIS que o servidor já está pronto para responder.
# Usando before_request garante que o healthcheck responde antes do init_db.
_db_inicializado = False

@app.before_request
def inicializar_na_primeira_requisicao():
    global _db_inicializado
    if not _db_inicializado:
        try:
            init_db()
            logger.info("Banco inicializado com sucesso.")
        except Exception as e:
            logger.error("ERRO ao inicializar banco: %s", str(e))
        finally:
            _db_inicializado = True  # Não tenta de novo mesmo se falhar

if __name__ == "__main__":
    modo = "PostgreSQL" if DATABASE_URL else "SQLite (local)"
    print(f"\n{'='*55}\n  🛒  MERCADINHO APP — {modo}\n{'='*55}")
    print("  Login: admin / admin123")
    print("  Totem: http://localhost:5000/totem")
    print("  Admin: http://localhost:5000/admin")
    print(f"{'='*55}\n")
    app.run(debug=False, host="0.0.0.0", port=int(os.environ.get("PORT",5000)))
