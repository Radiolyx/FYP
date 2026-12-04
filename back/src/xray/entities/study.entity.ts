import {
  CreateDateColumn,
  Entity,
  Column,
  JoinColumn,
  PrimaryGeneratedColumn,
  OneToOne,
} from 'typeorm';
import { PatientRecord } from './patient-record.entity.js';

export enum StudyType {
  CHEST_XRAY = 'chest_xray',
  MRI = 'mri',
  CT_SCAN = 'ct_scan',
}

@Entity('imaging_studies')
export class ImagingStudy {
  @PrimaryGeneratedColumn()
  id!: number;

  @Column({ type: 'integer' })
  radiologistId!: number;

  @Column({ type: 'enum', enum: StudyType, default: StudyType.CHEST_XRAY })
  type!: StudyType;

  @Column({ type: 'text', array: true, default: () => "'{}'" })
  dataset!: string[];

  @Column({ type: 'text', array: true, default: () => "'{}'" })
  modelsUsed!: string[];

  @Column({ type: 'jsonb' })
  report!: Record<string, unknown>;

  @OneToOne(() => PatientRecord, { nullable: true })
  @JoinColumn({
    name: 'patient_mrn',
    referencedColumnName: 'medicalRecordNumber',
  })
  patient!: PatientRecord | null;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt!: Date;
}
