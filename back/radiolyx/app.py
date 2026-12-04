
"""
app.py  -  Radiolyx web app:  upload X-ray -> 7 models -> MedGemma 1.5:4b reasoning -> structured report.

Run:   ollama serve            (separate terminal; medgemma1.5:4b already pulled)
       python app.py           then open http://127.0.0.1:5000
JSON:  POST /api/report  (form field "image")  -> report as JSON
"""
import os
import uuid
import threading
from flask import Flask, request, render_template_string, jsonify, send_from_directory
from dotenv import load_dotenv

BASE = os.path.dirname(os.path.abspath(__file__))
load_dotenv(os.path.join(BASE, "..", ".env"))

from predict import predict_all, warmup, model_status
from reasoning_engine import generate_report

UPLOAD_DIR = os.path.join(BASE, "uploads")
ALLOWED = {".png", ".jpg", ".jpeg", ".bmp", ".tif", ".tiff"}

app = Flask(__name__)
app.config["MAX_CONTENT_LENGTH"] = 51 * 1024 * 1024


def run_pipeline(file_storage, *, retain_image=False):
    ext = os.path.splitext(file_storage.filename or "")[1].lower()
    if ext not in ALLOWED:
        raise ValueError(f"Unsupported file type '{ext}'. Use PNG/JPG/TIFF.")
    os.makedirs(UPLOAD_DIR, exist_ok=True)
    name = uuid.uuid4().hex + ext
    path = os.path.join(UPLOAD_DIR, name)
    try:
        file_storage.save(path)
        probs = predict_all(path)                  # step 1: all models
        report = generate_report(probs)            # step 2+3: evidence -> MedGemma reasoning -> report
        if retain_image:
            report["image_name"] = name
        report["raw_probabilities"] = probs
        return report
    finally:
        if not retain_image:
            try:
                os.remove(path)
            except FileNotFoundError:
                pass


@app.get("/")
def index():
    return render_template_string(PAGE, report=None, error=None, status=model_status())


@app.get("/health")
def health():
    return jsonify(status="ready", models=model_status())


@app.post("/analyze")
def analyze():
    f = request.files.get("image")
    if not f or not f.filename:
        return render_template_string(PAGE, report=None, error="Please choose an X-ray image.",
                                      status=model_status()), 400
    try:
        report = run_pipeline(f, retain_image=True)
    except Exception as e:
        return render_template_string(PAGE, report=None, error=f"{type(e).__name__}: {e}",
                                      status=model_status()), 500
    return render_template_string(PAGE, report=report, error=None, status=model_status())


@app.post("/api/report")
def api_report():
    f = request.files.get("image")
    if not f or not f.filename:
        return jsonify(error="send the image as form field 'image'"), 400
    try:
        return jsonify(run_pipeline(f))
    except Exception as e:
        return jsonify(error=f"{type(e).__name__}: {e}"), 500


@app.get("/uploads/<name>")
def uploads(name):
    return send_from_directory(UPLOAD_DIR, name)


PAGE = """<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Radiolyx</title>
<style>
:root{--bg:#0d1117;--card:#161b22;--line:#2a313c;--tx:#e6edf3;--mut:#8b949e;--ac:#58a6ff;
--red:#f85149;--amb:#d29922;--grn:#3fb950}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--tx);font:15px/1.55 system-ui,Segoe UI,sans-serif}
.wrap{max-width:1000px;margin:0 auto;padding:24px 16px 60px}
h1{font-size:22px;margin:0 0 4px}h2{font-size:13px;letter-spacing:.08em;text-transform:uppercase;color:var(--mut);margin:0 0 12px}
.sub{color:var(--mut);margin-bottom:20px}
.card{background:var(--card);border:1px solid var(--line);border-radius:12px;padding:18px;margin-bottom:16px}
.row{display:grid;grid-template-columns:260px 1fr;gap:16px}@media(max-width:700px){.row{grid-template-columns:1fr}}
img.xr{width:100%;border-radius:8px;border:1px solid var(--line);background:#000}
button,input[type=file]::file-selector-button{background:var(--ac);color:#04111f;border:0;border-radius:8px;padding:9px 16px;font-weight:600;cursor:pointer}
input[type=file]{color:var(--mut)}
.err{border-color:var(--red);color:#ffb1ab}.warn{border-color:var(--amb);color:#f0d08a}
.f{border-top:1px solid var(--line);padding:14px 0}.f:first-of-type{border-top:0;padding-top:0}
.fh{display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap}
.name{font-weight:600;font-size:16px}
.pill{font-size:12px;padding:2px 9px;border-radius:99px;border:1px solid}
.present{color:var(--red);border-color:var(--red)}.uncertain{color:var(--amb);border-color:var(--amb)}
.high{color:var(--grn);border-color:var(--grn)}.moderate{color:var(--amb);border-color:var(--amb)}.low{color:var(--mut);border-color:var(--line)}
.bar{height:7px;background:#222a35;border-radius:5px;margin:9px 0;overflow:hidden}.bar i{display:block;height:100%}
.chips{display:flex;flex-wrap:wrap;gap:6px;margin:6px 0}.chip{font-size:12px;color:var(--mut);background:#1d2430;border-radius:6px;padding:2px 8px}
.why{color:#c9d1d9}.mut{color:var(--mut);font-size:13px}
ol,ul{margin:6px 0 0;padding-left:20px}
details{margin-top:6px}summary{cursor:pointer;color:var(--ac)}
pre{white-space:pre-wrap;background:#0b0f14;border:1px solid var(--line);border-radius:8px;padding:12px;color:#b6c0cc;font-size:13px}
</style></head><body><div class="wrap">
<h1>Radiolyx &middot; Chest X-ray Report</h1>
<div class="sub">7 trained models &rarr; evidence &rarr; MedGemma 1.5:4b reasoning &rarr; structured report</div>

<form class="card" method="post" action="/analyze" enctype="multipart/form-data"
      onsubmit="document.getElementById('go').textContent='Analysing... (models + reasoning, ~1 min)';document.getElementById('go').disabled=true">
  <input type="file" name="image" accept="image/*" required>
  <button id="go" type="submit">Analyse</button>
</form>

{% if error %}<div class="card err">{{ error }}</div>{% endif %}

{% if report %}
{% if report.llm_error %}<div class="card warn">Reasoning model unavailable ({{ report.llm_error }}). A rule-based explanation was used instead. Start Ollama: <code>ollama serve</code>.</div>{% endif %}
<div class="row">
  <div class="card"><h2>Image</h2><img class="xr" src="/uploads/{{ report.image_name }}"></div>
  <div class="card"><h2>Impression</h2>
    <ol>{% for x in report.impression %}<li>{{ x }}</li>{% endfor %}</ol>
    {% if report.differential %}<h2 style="margin-top:16px">Differential</h2><ul>{% for x in report.differential %}<li>{{ x }}</li>{% endfor %}</ul>{% endif %}
    {% if report.recommendations %}<h2 style="margin-top:16px">Recommendations</h2><ul>{% for x in report.recommendations %}<li>{{ x }}</li>{% endfor %}</ul>{% endif %}
  </div>
</div>

<div class="card"><h2>Findings &amp; reasoning</h2>
{% for f in report.findings %}
  <div class="f">
    <div class="fh"><span class="name">{{ f.label }}</span>
      <span><span class="pill {{ f.status }}">{{ f.status }}</span>
      <span class="pill {{ f.confidence }}">{{ f.confidence }} confidence</span></span></div>
    <div class="bar"><i style="width:{{ (f.probability*100)|round|int }}%;background:{{ 'var(--red)' if f.status=='present' else 'var(--amb)' }}"></i></div>
    <div class="mut">mean probability {{ (f.probability*100)|round|int }}% &middot; {{ f.models_agreeing }} models agree</div>
    <div class="chips">{% for m,p in f.per_model.items() %}<span class="chip">{{ m }} {{ (p*100)|round|int }}%</span>{% endfor %}</div>
    <div class="why">{{ f.reasoning }}</div>
  </div>
{% else %}<div class="mut">No finding above the uncertainty threshold.</div>{% endfor %}
{% if report.not_detected %}<div class="mut" style="margin-top:12px">Not detected: {{ report.not_detected|join(', ') }}</div>{% endif %}
{% if report.no_finding_probability is not none %}<div class="mut">Models' "No Finding" score: {{ (report.no_finding_probability*100)|round|int }}%</div>{% endif %}
</div>

{% if report.reasoning_trace %}<div class="card"><h2>Reasoning trace (MedGemma 1.5:4b)</h2>
<details><summary>Show model thinking</summary><pre>{{ report.reasoning_trace }}</pre></details></div>{% endif %}

<div class="card"><h2>Limitations</h2><div class="mut">{{ report.limitations }}</div>
<div class="mut" style="margin-top:8px">Models used: {{ report.models_used|join(', ') }}</div></div>
{% endif %}

<div class="mut">Model status &mdash; loaded: {{ status.loaded|length }}
{% if status.skipped %}&middot; skipped: {% for k,v in status.skipped.items() %}<br>{{ k }}: {{ v }}{% endfor %}{% endif %}</div>
</div></body></html>"""


if __name__ == "__main__":
    print("Starting Radiolyx API...")
    threading.Thread(
        target=lambda: (print("Loading models in the background..."),
                        print(warmup())),
        name="radiolyx-model-warmup",
        daemon=True,
    ).start()
    app.run(host="127.0.0.1", port=5000, debug=False)
