import {
  CreateDateColumn,
  Entity,
  Column,
  PrimaryColumn,
} from 'typeorm';

@Entity('patient_records')
export class PatientRecord {
  @PrimaryColumn({ name: 'mrn', type: 'varchar', length: 41 })
  medicalRecordNumber!: string;

  @Column({ name: 'patient_name', type: 'varchar', length: 160 })
  name!: string;

  @Column({ name: 'date_of_birth', type: 'date' })
  dateOfBirth!: string;

  @Column({ type: 'varchar', length: 32, nullable: true })
  sex!: string | null;

  @Column({ name: 'exam_date', type: 'date' })
  examDate!: string;

  @Column({
    name: 'referring_clinician',
    type: 'varchar',
    length: 160,
    nullable: true,
  })
  referringClinician!: string | null;

  @Column({ name: 'clinical_indication', type: 'text', nullable: true })
  clinicalIndication!: string | null;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt!: Date;
}
