import unittest

from reasoning_engine import (
    LLMOut,
    assemble_report,
    build_evidence,
    report_to_text,
    rule_based_reasoning,
)


class ImpressionTests(unittest.TestCase):
    def make_llm(self, impression):
        return LLMOut(
            findings=[],
            narrative="Model summary.",
            impression=impression,
            differential=[],
            recommendations=[],
        )

    def test_impression_is_limited_to_four_model_findings(self):
        evidence = build_evidence(
            {
                "model": {
                    "Finding A": 0.95,
                    "Finding B": 0.80,
                    "Finding C": 0.70,
                    "Finding D": 0.55,
                    "Finding E": 0.50,
                    "Finding F": 0.45,
                    "Not Detected": 0.20,
                }
            }
        )
        report = assemble_report(
            evidence,
            self.make_llm(["Not Detected"] * 20),
        )

        self.assertEqual(len(report["impression"]), 4)
        self.assertIn("Finding A", report["impression"][0])
        self.assertIn("Finding D", report["impression"][3])
        self.assertTrue(
            all("Not Detected" not in item for item in report["impression"])
        )

    def test_impression_has_a_concise_empty_state(self):
        evidence = build_evidence({"model": {"Finding A": 0.1}})
        report = assemble_report(evidence, self.make_llm([""] * 20))

        self.assertEqual(
            report["impression"],
            ["No findings above the model reporting thresholds."],
        )

    def test_structured_reasoning_fields_are_included_in_report_and_text(self):
        evidence = build_evidence(
            {"model": {"Cardiomegaly": 0.82, "Edema": 0.68}},
            {"Cardiomegaly": {"text": "cardiac silhouette"}},
        )
        llm = LLMOut(
            findings=[],
            narrative="Cardiomegaly and possible edema were flagged.",
            impression=["Cardiomegaly."],
            differential=["Cardiac dysfunction"],
            recommendations=["Clinical correlation."],
            detailed_reasoning="The findings may be related but do not confirm a cardiac process.",
            clinical_significance="Clinical correlation is appropriate.",
            examination_overview="Examination: Chest X-ray. Image quality: Unable to determine.",
        )

        report = assemble_report(evidence, llm)
        text = report_to_text(report)

        self.assertEqual(report["detailed_reasoning"], llm.detailed_reasoning)
        self.assertEqual(report["clinical_significance"], llm.clinical_significance)
        self.assertIn("# RADIOLYX - CHEST X-RAY ANALYSIS REPORT", text)
        self.assertIn("## 3. Detailed Medical Reasoning", text)
        self.assertIn("## 7. Important Disclaimer", text)

    def test_fallback_uses_medical_explanation_without_model_statistics(self):
        evidence = build_evidence(
            {
                "model": {
                    "Lung Opacity": 0.82,
                    "Atelectasis": 0.20,
                }
            }
        )
        fallback = rule_based_reasoning(evidence)
        lung_opacity = next(
            finding for finding in fallback.findings
            if finding.label == "Lung Opacity"
        )

        self.assertIn("Medical Explanation", lung_opacity.reasoning)
        self.assertIn("alveolar", lung_opacity.medical_explanation.lower())
        self.assertNotIn("highest", lung_opacity.reasoning.lower())
        self.assertNotIn("models agree", lung_opacity.reasoning.lower())
        self.assertNotIn("evidence suggests", lung_opacity.reasoning.lower())

    def test_fallback_synthesizes_related_findings_without_repeating_them(self):
        evidence = build_evidence(
            {"model": {"Lung Opacity": 0.53, "Atelectasis": 0.54}}
        )

        synthesis = rule_based_reasoning(evidence)

        self.assertIn("Possible", synthesis.narrative)
        self.assertIn("radiologist review", synthesis.narrative)
        self.assertIn("increase radiographic density", synthesis.detailed_reasoning)
        self.assertEqual(synthesis.detailed_reasoning.count("Atelectasis"), 1)
        self.assertNotIn("remains uncertain and requires radiological correlation", synthesis.narrative)
        self.assertIn("original X-ray", synthesis.clinical_significance)


if __name__ == "__main__":
    unittest.main()
