"""
reasoning_engine.py  -  turns model outputs into a detailed, structured report.

    model_probs (+ locations from Grad-CAM)
        --build_evidence()-->  evidence  (facts, computed by code)
        --MedGemma 1.5:4b--------->   reasoning text only
        --assemble_report()->  final report dict

Facts (probability, status, agreement, confidence, location) are ALWAYS computed in Python.
MedGemma only explains them, so a 4B model cannot invent numbers, findings or locations.
If Ollama is not running, a rule-based explanation is used (report still works).

pip install ollama pydantic      |      ollama pull medgemma1.5:4b
"""
import json
import os
from pydantic import BaseModel

# ------------------------------------------------------------------ settings
MODEL_NAME = "medgemma1.5:4b"
PRESENT_AT = 0.60      # mean probability >= this  -> "present"
ABSENT_BELOW = 0.35    # mean probability <  this  -> "absent"; in between -> "uncertain"
VOTE_AT = 0.50         # a single model "votes yes" at this probability
MAX_FINDINGS_TO_LLM = 4
MAX_IMPRESSION_ITEMS = 4
REASONING_TIMEOUT_SECONDS = float(os.getenv("RADIOLYX_LLM_TIMEOUT", "8"))

RELATED_GROUPS = [
    {"Lung Opacity", "Infiltration", "Consolidation", "Pneumonia", "Edema", "Atelectasis"},
    {"Lung Lesion", "Mass", "Nodule"},
    {"Pleural Effusion", "Pleural Other", "Pleural Thickening"},
    {"Cardiomegaly", "Enlarged Cardiomediastinum", "Edema"},
]
NON_DISEASE = {"Support Devices": "a medical device, not a disease",
               "Fracture": "a bony finding, not a lung disease"}
ORIENTATION = ("Sides are the PATIENT's right/left (patient's right = image left). "
               "Locations come from Grad-CAM heatmaps of the CNN models: approximate, not "
               "bounding boxes, and valid only if the image is a standard upright frontal view.")


# ============================================== STEP 1+2: evidence (no LLM)
def _confidence(status, votes, n, spread):
    frac = votes / n
    if status == "present":
        if frac == 1.0 and n >= 3 and spread <= 0.40:
            return "high"
        return "moderate" if frac >= 0.5 else "low"
    return "moderate" if frac >= 0.5 else "low"          # uncertain findings are never "high"


def build_evidence(model_probs, locations=None):
    """
    model_probs = {"biovilt_chexpert": {"Cardiomegaly": 0.31, ...}, ...}
    locations   = {"Pleural Effusion": {"text": "...", "overlay": "x.png", ...}, ...}  (optional)
    """
    locations = locations or {}
    models = list(model_probs)
    labels = sorted({l for p in model_probs.values() for l in p})

    nf = [p["No Finding"] for p in model_probs.values() if "No Finding" in p]
    no_finding = round(sum(nf) / len(nf), 3) if nf else None
    labels = [l for l in labels if l != "No Finding"]

    findings, absent = [], []
    for label in labels:
        per_model = {m: round(model_probs[m][label], 3) for m in models if label in model_probs[m]}
        vals = list(per_model.values())
        prob = round(sum(vals) / len(vals), 3)
        votes = sum(v >= VOTE_AT for v in vals)
        status = "present" if prob >= PRESENT_AT else "absent" if prob < ABSENT_BELOW else "uncertain"
        if status == "absent":
            absent.append(label)
            continue
        best = max(per_model, key=per_model.get)
        worst = min(per_model, key=per_model.get)
        findings.append({
            "label": label, "status": status, "probability": prob,
            "models_agreeing": f"{votes}/{len(vals)}",
            "per_model": per_model,
            "highest_model": f"{best} ({per_model[best]:.2f})",
            "lowest_model": f"{worst} ({per_model[worst]:.2f})",
            "confidence": _confidence(status, votes, len(vals), max(vals) - min(vals)),
            "note": NON_DISEASE.get(label),
            "location": (locations.get(label) or {}).get("text"),
        })

    findings.sort(key=lambda f: (f["status"] != "present", -f["probability"]))
    active = {f["label"] for f in findings}
    for f in findings:
        rel = set().union(*[g for g in RELATED_GROUPS if f["label"] in g]) - {f["label"]}
        f["related_findings"] = sorted(rel & active)

    return {"findings": findings, "absent_labels": absent,
            "no_finding_probability": no_finding, "models_used": models,
            "heatmaps": {l: v.get("overlay") for l, v in locations.items() if v.get("overlay")},
            "location_models": {l: v.get("models") for l, v in locations.items()},
            "orientation_note": ORIENTATION}


# =========================================== STEP 3: MedGemma writes the reasoning
class FindingReasoning(BaseModel):
    label: str
    reasoning: str        # 3-5 sentences
    confirm_with: str     # what would confirm / exclude it
    medical_explanation: str = ""
    radiological_significance: str = ""
    clinical_significance: str = ""


class LLMOut(BaseModel):
    findings: list[FindingReasoning]
    narrative: str        # radiologist-style paragraph
    impression: list[str]
    differential: list[str]
    recommendations: list[str]
    detailed_reasoning: str = ""
    clinical_significance: str = ""
    examination_overview: str = ""
    final_disclaimer: str = (
        "This report is generated by Radiolyx, an AI-assisted medical image analysis and "
        "decision-support system. The findings represent automated model predictions and "
        "AI-generated interpretations. They are not a definitive medical diagnosis and must "
        "be reviewed and validated by a qualified radiologist or healthcare professional."
    )


SYSTEM = """You are the RADIOLYX medical imaging reasoning engine, powered by MedGemma 1.5.
You receive chest X-ray image-analysis evidence. You cannot see the image and must not infer findings beyond the
supplied labels or claim that an abnormality is visually confirmed.

MEDICAL WRITING RULES:
- Never discuss mean probability, model agreement, confidence scores, highest/lowest models or model voting in the
  medical explanation. These values may remain in separate technical fields only.
- Never use phrases such as "the model thinks", "the evidence suggests", "evidence indicates a finding", or
  "this is model-predicted".
- Use complete, detailed, professional radiological sentences.
- Explain what the condition is, how it develops, why it occurs, how it affects lung or cardiac function, and what
  it means clinically.
- Explain the typical radiographic appearance only when appropriate; do not invent a distribution or anatomy.
- For Lung Opacity or Infiltration, describe a nonspecific radiographic appearance and possible mechanisms. Do not
  automatically convert it into pneumonia, consolidation, edema or atelectasis.
- Do not present a general opacity as a diagnosis or provide an unnecessary differential list.
- Do not fabricate symptoms, history, measurements, visual observations or anatomical locations.

For EACH item in "findings" write:
- reasoning: detailed academic medical reasoning only.
- medical_explanation: a detailed paragraph describing the underlying pathology, anatomical changes and physiological
  consequences.
- radiological_significance: a detailed paragraph describing the characteristic chest-radiograph appearance and relevant
  radiological features without asserting that they are visibly confirmed.
- clinical_significance: a detailed paragraph describing potential implications and associated conditions.
- confirm_with: set this to "Radiologist review and clinical correlation are required." or leave a similarly neutral
  statement; do not emphasize routine prior/lateral comparison unless clinically justified.

Also generate:
- examination_overview: a concise overview naming "Chest X-ray", the available image-analysis evidence, and whether
  image quality can be determined. It is not available directly here, so state "Image quality: Unable to determine"
  unless evidence explicitly indicates otherwise.
- narrative: one radiologist-style paragraph. Put present findings first, uncertain findings next using "possible" or
  "suggestive of", and pertinent negatives afterward.
- detailed_reasoning: explain relationships between the detected abnormalities and possible mechanisms or differential
  considerations. Present these as possibilities, not diagnoses.
- clinical_significance: explain potential importance, relevant complications or associated conditions, and urgent
  assessment needs only when supported.
- impression: 2-4 concise short points. Include at most four present or uncertain findings and do not list every
  absent label.
- differential: conditions only when medically relevant to the supplied findings.
- recommendations: general clinical correlation or further imaging/specialist review when justified.
  No drug names or doses.
- final_disclaimer: use the exact standard Radiolyx disclaimer.

OUTPUT REQUIREMENTS:
- Use a clear, objective, evidence-based tone.
- Distinguish findings supported by supplied evidence, possible interpretations and uncertain observations.
- Do not claim certainty. Do not invent symptoms, history, measurements or anatomy.
- If no abnormalities are present, do not call the X-ray normal; say no supplied model predictions crossed the
  reporting threshold and independent radiological review remains necessary.
- If pneumothorax or another potentially urgent finding is suspected, highlight the need for prompt clinical assessment."""


def ask_medgemma(evidence):
    import ollama
    payload = {k: v for k, v in evidence.items() if k not in ("heatmaps", "location_models")}
    payload["findings"] = evidence["findings"][:MAX_FINDINGS_TO_LLM]
    client = ollama.Client(
        host=os.getenv("OLLAMA_HOST"),
        timeout=REASONING_TIMEOUT_SECONDS,
    )
    kwargs = dict(
        model=MODEL_NAME,
        messages=[{"role": "system", "content": SYSTEM},
                  {"role": "user", "content": json.dumps(payload)}],
        format=LLMOut.model_json_schema(),
        think=False,
        keep_alive="5m",
        options={
            "temperature": 0.2,
            "num_ctx": 3072,
            "num_predict": 500,
        },
    )
    resp = client.chat(**kwargs)
    trace = getattr(resp.message, "thinking", "") or ""
    return LLMOut.model_validate_json(resp.message.content), trace


# ----------------------------------------------------------- rule-based fallback
MEDICAL_TEMPLATES = {
    "Atelectasis": {
        "medical": "Atelectasis is the loss of normal aeration in a region of lung caused by partial or complete alveolar collapse. It may result from airway obstruction, mucus plugging, reduced surfactant activity, external compression, or impaired regional ventilation.",
        "radiological": "Atelectatic lung may appear as linear, plate-like, wedge-shaped, or lobar increased density on a chest radiograph. Volume loss can produce fissural displacement, diaphragmatic elevation, hilar retraction, or compensatory hyperinflation of adjacent lung.",
        "clinical": "The functional consequence is reduced ventilation and gas exchange in the affected region, with possible increased risk of retained secretions or infection. Clinical significance depends on extent, persistence, and associated airway or compressive disease.",
    },
    "Cardiomegaly": {
        "medical": "Cardiomegaly refers to enlargement of the cardiac silhouette, which may reflect chamber dilation, ventricular hypertrophy, pericardial fluid, or projection-related factors. Sustained pressure or volume overload can contribute to structural cardiac remodeling.",
        "radiological": "On a properly positioned posteroanterior chest radiograph, cardiac enlargement is assessed from the cardiac silhouette relative to the internal thoracic diameter and by any contour or chamber abnormality. AP projection, inspiration, rotation, and magnification can alter apparent size.",
        "clinical": "Cardiac enlargement may accompany hypertension, cardiomyopathy, valvular disease, congenital heart disease, or heart failure, but silhouette enlargement alone does not establish a specific cardiac diagnosis.",
    },
    "Consolidation": {
        "medical": "Consolidation represents alveolar filling or displacement of normally aerated lung by inflammatory exudate, edema fluid, blood, pus, or other material. The process increases regional lung density and may impair gas transfer.",
        "radiological": "Consolidation typically creates a homogeneous or focal increase in pulmonary density. Air bronchograms may be visible when aerated bronchi remain surrounded by opacified alveoli, and the distribution may be segmental or lobar.",
        "clinical": "Possible causes include infection, aspiration, hemorrhage, inflammatory disease, or other alveolar-filling processes. Clinical correlation and follow-up are important because consolidation is a radiographic pattern rather than a specific diagnosis.",
    },
    "Edema": {
        "medical": "Pulmonary edema is the accumulation of abnormal fluid in the pulmonary interstitial and alveolar compartments. Cardiogenic edema commonly reflects elevated hydrostatic pressure, whereas non-cardiogenic edema may arise from increased vascular permeability or other systemic processes.",
        "radiological": "Typical features may include perihilar or diffuse hazy opacities, vascular redistribution, septal lines, and pleural effusions, although none of these features is universally present.",
        "clinical": "The extent and distribution of edema can affect ventilation and oxygen exchange. Associated heart failure, renal or vascular fluid imbalance, aspiration, inflammation, or acute lung injury may be relevant depending on clinical context.",
    },
    "Pleural Effusion": {
        "medical": "A pleural effusion is an abnormal accumulation of fluid in the pleural space. It may arise from hydrostatic pressure changes, inflammatory or infectious pleural disease, lymphatic obstruction, malignancy, or systemic fluid imbalance.",
        "radiological": "Effusion commonly appears as basal or dependent homogeneous opacity with costophrenic angle blunting or a meniscus-like fluid level. Small effusions may be difficult to detect on supine or suboptimal radiographs.",
        "clinical": "The fluid burden can limit lung expansion and reduce ventilation in the adjacent lung. The underlying cause should be considered through clinical correlation, with thoracic imaging or pleural sampling when clinically indicated.",
    },
    "Effusion": {
        "medical": "A pleural effusion is an abnormal accumulation of fluid in the pleural space. It may arise from heart failure, infection, inflammation, malignancy, lymphatic obstruction, or systemic disease.",
        "radiological": "Effusion commonly produces dependent or basal opacity, costophrenic angle blunting, and a meniscal contour.",
        "clinical": "Pleural fluid can restrict expansion of the adjacent lung and reduce effective ventilation. Evaluation depends on volume, laterality, associated findings, and clinical context.",
    },
    "Emphysema": {
        "medical": "Emphysema is characterized by permanent destruction of alveolar walls and loss of pulmonary elastic recoil. It increases lung compliance and may impair small-airway support and gas exchange.",
        "radiological": "Possible features include hyperinflation, flattened hemidiaphragms, increased pulmonary lucency, widened intercostal spacing, and reduced peripheral vascular markings.",
        "clinical": "Emphysema is associated with airflow limitation and chronic dyspnea, most commonly in the setting of tobacco exposure or certain inherited or occupational conditions. A chest radiograph may support but cannot fully establish emphysema.",
    },
    "Fibrosis": {
        "medical": "Pulmonary fibrosis reflects chronic connective-tissue deposition and architectural remodeling within the lung. Fibrotic change reduces lung compliance and disturbs normal alveolar gas exchange.",
        "radiological": "The pattern may include peripheral or basal reticular opacities, volume loss, traction bronchiectasis, honeycombing, or distortion of normal lung architecture.",
        "clinical": "The finding may accompany idiopathic interstitial lung disease, connective-tissue disease, occupational exposure, prior inflammation or radiation injury. Imaging alone cannot identify the specific cause.",
    },
    "Hernia": {
        "medical": "A thoracic hernia, commonly a hiatal hernia, represents protrusion of abdominal contents or a gas-containing gastric structure through the diaphragmatic hiatus or an acquired diaphragmatic defect.",
        "radiological": "A suspected hiatal hernia may appear as a retrocardiac air or air-fluid-containing structure. A focal diaphragmatic defect or abnormal abdominal organ position may produce a more complex contour.",
        "clinical": "Many hernias are incidental, but larger or complicated hernias can cause reflux, dysphagia, postprandial symptoms, compression, obstruction, or ischemic injury.",
    },
    "Infiltration": {
        "medical": "Infiltration is a nonspecific radiographic term for abnormal material or tissue density within lung parenchyma. The change may arise from interstitial or air-space fluid, inflammatory or cellular exudate, hemorrhage, or other replacement processes.",
        "radiological": "Pulmonary infiltration may appear as diffuse or focal increased density with ill-defined, interstitial, or air-space characteristics. Its distribution, margins, and associated findings are more informative than the term itself.",
        "clinical": "The finding requires clinical and radiological correlation because it is not a specific diagnosis and does not by itself establish infection or a particular lung disease.",
    },
    "Lung Opacity": {
        "medical": "Lung opacity refers to an area of increased radiographic density within the pulmonary fields, resulting from reduced normal air content. Air within alveolar or interstitial spaces may be replaced or displaced by fluid, inflammatory exudate, blood, or cellular material.",
        "radiological": "The affected region appears relatively white compared with normally aerated lung. The significance depends on distribution, margins, density, volume effect, and associated pleural or airway features.",
        "clinical": "Lung opacity is a nonspecific radiographic finding. It may accompany consolidation, edema, atelectasis, infiltration, infection, or hemorrhage, but the specific cause cannot be determined from opacity alone.",
    },
    "Mass": {
        "medical": "A pulmonary mass is a focal opacity generally measuring larger than 3 cm and may represent abnormal proliferation, organized infection, infarction, or a benign or malignant lesion.",
        "radiological": "The apparent size, margins, density, contour, location, and relationship to adjacent structures are important descriptive features. A mass can be solid or partly cavitary and may be associated with atelectasis or pleural disease.",
        "clinical": "Primary or metastatic malignancy remains an important consideration, particularly in appropriate clinical risk settings, but a chest radiograph cannot establish histology.",
    },
    "Nodule": {
        "medical": "A pulmonary nodule is a rounded or focal opacity measuring 3 cm or less. It may represent a healed granuloma, benign tumor, focal infection, vascular lesion, or a primary or metastatic neoplastic process.",
        "radiological": "Margin, density, size, multiplicity, and stability over time are more specific imaging features than the simple presence of a nodule.",
        "clinical": "Malignancy cannot be excluded or confirmed from a chest radiograph alone. Comparison with prior imaging and appropriate follow-up or cross-sectional imaging may be clinically relevant.",
    },
    "Pleural Thickening": {
        "medical": "Pleural thickening is fibrosis or inflammatory thickening of the parietal or visceral pleural membrane. Chronic pleural injury, infection, hemorrhage, trauma, or asbestos-related disease may contribute.",
        "radiological": "It may produce localized or diffuse pleural opacity, apical caps, or a band-like contour adjacent to the chest wall. Calcification or volume reduction may indicate chronic or previous disease.",
        "clinical": "The finding can restrict pleural excursion and lung expansion. Asbestos exposure and previous pleural or pulmonary infection are possible relevant associations.",
    },
    "Pneumonia": {
        "medical": "Pneumonia is infection and inflammation of pulmonary tissue, with alveolar or interstitial inflammatory change that may reduce gas exchange. It may be bacterial, viral, fungal, or related to aspiration.",
        "radiological": "Common patterns include focal or multifocal air-space opacity, segmental or lobar consolidation, air bronchograms, and sometimes pleural effusion. Imaging findings overlap substantially with noninfectious disease.",
        "clinical": "Clinical significance depends on extent, physiological effect, and host factors. A radiograph cannot determine the causative organism, and suspected respiratory infection requires clinical correlation.",
    },
    "Pneumothorax": {
        "medical": "Pneumothorax is air within the pleural space that separates the visceral pleural surface from the chest wall and can partially or fully reduce lung expansion.",
        "radiological": "A suspected pneumothorax may show a visible visceral pleural line with absent peripheral lung markings. Radiographic assessment should consider mediastinal position and diaphragmatic contour when tension physiology is possible.",
        "clinical": "A large pneumothorax or tension physiology can compromise ventilation and venous return and may require urgent clinical assessment.",
    },
    "Fracture": {
        "medical": "A fracture is a discontinuity of a bony structure that may involve the ribs or other portions of the thoracic skeleton. It may follow trauma and is not, by itself, a pulmonary disease.",
        "radiological": "A rib fracture may appear as a cortical step, lucent disruption, displacement, or callus in a healing lesion. Overlying soft tissues and projection can limit detection.",
        "clinical": "Associated complications can include pain, pleural injury, pneumothorax, hemothorax, or pulmonary contusion. Correlation with mechanism and clinical symptoms is important.",
    },
    "Support Devices": {
        "medical": "Support devices are medical apparatus visible on the chest radiograph. They include lines, tubes, electrodes, catheters, or implanted devices rather than intrinsic lung disease.",
        "radiological": "Support devices are recognized by their radiodense or tube-like configuration and relationship to the thoracic anatomy. Position should be interpreted with the clinical purpose of the device.",
        "clinical": "A device may require verification of expected position and assessment for complications, without interpreting the device itself as a disease process.",
    },
}


def rule_based_reasoning(evidence):
    out = []
    relationship_notes = []
    for f in evidence["findings"]:
        template = MEDICAL_TEMPLATES.get(f["label"])
        if template:
            medical = template["medical"]
            radiological = template["radiological"]
            clinical = template["clinical"]
        else:
            medical = (
                f"{f['label']} denotes an abnormal radiographic or thoracic finding that requires interpretation "
                "in the context of the lung, pleural space, mediastinum, or supporting structures."
            )
            radiological = (
                "The characteristic appearance depends on the underlying process and may include a focal or diffuse "
                "change in density, contour, or anatomical position."
            )
            clinical = (
                "Clinical significance depends on the specific anatomical abnormality and associated findings. "
                "Radiologist and clinical correlation are required before a diagnosis is established."
            )
        reasoning = (
            f"**Medical Explanation:** {medical}\n\n"
            f"**Radiological Significance:** {radiological}\n\n"
            f"**Clinical Significance:** {clinical}"
        )
        out.append(FindingReasoning(
            label=f["label"],
            reasoning=reasoning,
            confirm_with="Radiologist review and clinical correlation are required.",
            medical_explanation=medical,
            radiological_significance=radiological,
            clinical_significance=clinical,
        ))
        if f["related_findings"]:
            relationship_notes.append(
                f"{f['label']} and " + ", ".join(f["related_findings"]) +
                " may reflect related pulmonary or pleural processes, although a causal relationship cannot be established."
            )
    present = [f for f in evidence["findings"] if f["status"] == "present"]
    unsure = [f for f in evidence["findings"] if f["status"] == "uncertain"]
    imp = [f"{f['label']} may be present." if f["status"] == "uncertain"
           else f"{f['label']} is identified as a reported finding." for f in evidence["findings"]]
    narrative = " ".join(
        [f"{f['label']} is identified in the supplied findings." for f in present]
        + [f"{f['label']} remains uncertain and requires radiological correlation." for f in unsure]
    ) or "No abnormality crossed the reporting threshold. Independent radiological review remains necessary."
    detailed_reasoning = " ".join(relationship_notes) or (
        "No relationships between detected abnormalities can be established from the supplied model evidence."
    )
    clinical_significance = (
        "The findings are AI model predictions and may have clinical importance that requires correlation with "
        "symptoms, examination findings and prior imaging." if evidence["findings"] else
        "No supplied model prediction crossed the reporting threshold; this is not confirmation that the chest X-ray is normal."
    )
    return LLMOut(findings=out, narrative=narrative,
                  impression=imp or ["No significant abnormality flagged."],
                  differential=[], recommendations=["Clinical correlation and review by a radiologist."],
                  detailed_reasoning=detailed_reasoning,
                  clinical_significance=clinical_significance,
                  examination_overview="Examination: Chest X-ray. Available image information: model predictions and approximate heatmap-derived locations. Image quality: Unable to determine.")


# ====================================== STEP 4: merge facts (code) + text (LLM)
def _build_impression(evidence):
    impression = []
    for finding in evidence["findings"][:MAX_IMPRESSION_ITEMS]:
        if finding["status"] == "present":
            impression.append(
                f"{finding['label']}."
            )
        else:
            impression.append(
                f"Possible {finding['label']}."
            )
    return impression or ["No findings above the model reporting thresholds."]


def assemble_report(evidence, llm, trace="", llm_error=None):
    text = {r.label: r for r in llm.findings}                  # unknown labels are ignored
    fb = {r.label: r for r in rule_based_reasoning(evidence).findings}
    findings = []
    for f in evidence["findings"]:
        r = text.get(f["label"]) or fb[f["label"]]
        fallback = fb[f["label"]]
        findings.append({
            **f,
            "reasoning": r.reasoning or fallback.reasoning,
            "confirm_with": r.confirm_with,
            "medical_explanation": r.medical_explanation or fallback.medical_explanation,
            "radiological_significance": r.radiological_significance or fallback.radiological_significance,
            "clinical_significance": r.clinical_significance or fallback.clinical_significance,
            "heatmap": evidence["heatmaps"].get(f["label"]),
        })
    return {
        "findings": findings,
        "not_detected": evidence["absent_labels"],
        "no_finding_probability": evidence["no_finding_probability"],
        "models_used": evidence["models_used"],
        "narrative": llm.narrative,
        "impression": _build_impression(evidence),
        "differential": llm.differential,
        "recommendations": llm.recommendations,
        "examination_overview": llm.examination_overview,
        "detailed_reasoning": llm.detailed_reasoning,
        "clinical_significance": llm.clinical_significance,
        "final_disclaimer": llm.final_disclaimer,
        "orientation_note": evidence["orientation_note"],
        "limitations": "AI-generated decision support built from image-model outputs. It is not a "
                       "diagnosis and must be reviewed by a qualified clinician.",
        "reasoning_trace": trace,
        "llm_error": llm_error,
    }


def generate_report(model_probs, locations=None, ask=ask_medgemma):
    evidence = build_evidence(model_probs, locations)
    if not evidence["findings"]:                          # nothing to explain -> skip the LLM
        llm = LLMOut(findings=[], narrative="No significant abnormality is flagged by the models.",
                     impression=["No significant abnormality flagged by the models."],
                     differential=[], recommendations=["Routine clinical follow-up as appropriate."],
                     detailed_reasoning="No relationships between detected abnormalities can be established because no findings crossed the reporting thresholds.",
                     clinical_significance="No supplied model prediction crossed the reporting threshold; this is not confirmation that the chest X-ray is normal.",
                     examination_overview="Examination: Chest X-ray. Available image information: model predictions. Image quality: Unable to determine.")
        return assemble_report(evidence, llm)
    if os.getenv("RADIOLYX_USE_MEDGEMMA", "").strip().lower() not in {"1", "true", "yes"}:
        return assemble_report(evidence, rule_based_reasoning(evidence))
    try:
        llm, trace = ask(evidence)
        return assemble_report(evidence, llm, trace)
    except Exception as e:
        last_err = f"{type(e).__name__}: {e}"
        return assemble_report(evidence, rule_based_reasoning(evidence), "", last_err)


def report_to_text(rep):
    out = ["# RADIOLYX - CHEST X-RAY ANALYSIS REPORT",
           "\n## 1. Examination Overview",
           rep.get("examination_overview") or
           "Examination: Chest X-ray\nAvailable image information: Model predictions and approximate heatmap-derived locations.\nImage quality: Unable to determine.",
           "\n## 2. AI-Detected Findings"]
    for f in rep["findings"]:
        out.append(f"\n### {f['label']}")
        out.append(f"\n**Medical Explanation:** {f.get('medical_explanation') or f['reasoning']}")
        out.append(f"\n**Radiological Significance:** {f.get('radiological_significance') or 'Radiological interpretation requires direct review of the chest radiograph.'}")
        out.append(f"\n**Clinical Significance:** {f.get('clinical_significance') or 'Clinical significance requires correlation with symptoms and additional clinical information.'}")
    if rep["not_detected"]:
        out.append("\n**Not detected by the supplied model predictions:** " + ", ".join(rep["not_detected"]))
    out += ["\n## 3. Detailed Medical Reasoning",
            rep.get("detailed_reasoning") or rep["narrative"],
            "\n## 4. Clinical Significance",
            rep.get("clinical_significance") or
            "The findings require correlation with symptoms, examination findings and prior imaging.",
            "\n## 5. Recommendations"]
    out += [f"- {x}" for x in rep["recommendations"]] if rep["recommendations"] else [
        "- Clinical correlation and radiologist review."]
    out += ["\n## 6. Final Impression"]
    out += [f"{i + 1}. {x}" for i, x in enumerate(rep["impression"])]
    if rep["differential"]:
        out += ["\n**Possible differential considerations:**"] + [f"- {x}" for x in rep["differential"]]
    out += ["\n## 7. Important Disclaimer",
            rep.get("final_disclaimer") or rep["limitations"],
            "\n**Image interpretation limitation:** " + rep["orientation_note"],
            "\n**Limitations:** " + rep["limitations"]]
    return "\n".join(out)
