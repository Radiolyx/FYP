export type XrayFinding = {
  label: string
  status: 'present' | 'uncertain'
  probability: number
  models_agreeing: string
  confidence: string
  reasoning: string
  location: string | null
  confirm_with: string
  medical_explanation?: string
  radiological_significance?: string
  clinical_significance?: string
}

export type XrayReport = {
  study_id?: number
  medical_record_number?: string
  study_type?: 'chest_xray' | 'mri' | 'ct_scan'
  dataset?: string[]
  findings: XrayFinding[]
  not_detected: string[]
  narrative: string
  impression: string[]
  models_used: string[]
  limitations: string
  llm_error: string | null
  examination_overview?: string
  detailed_reasoning?: string
  clinical_significance?: string
  no_finding_probability?: number | null
  differential?: string[]
  recommendations?: string[]
  final_disclaimer?: string
}
