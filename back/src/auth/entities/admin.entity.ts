import { Column, Entity, PrimaryColumn } from 'typeorm';

@Entity('admins')
export class Admin {
  @PrimaryColumn({ type: 'smallint' })
  id!: number;

  @Column({ type: 'varchar', length: 255, unique: true })
  email!: string;

  @Column({ type: 'varchar', select: false })
  passwordHash!: string;
}
