import { query, generateUUID } from '@/lib/database/db';
import { getNowInBusinessTimezone } from '@/lib/business/timezoneService';
import type { ContextoOperacion } from '@/lib/transaction/contract';
import { resolverTransaccion } from '@/lib/transaction/infrastructure';

export interface AuditLog {
  id?: string;
  user_id?: string | number;
  action: string;
  resource_type?: string;
  resource_id?: string;
  details?: unknown;
  ip_address?: string;
  created_at?: Date | string;
}

export class AuditRepository {
  static async log(data: AuditLog, contexto?: ContextoOperacion): Promise<void> {
    const id = generateUUID();
    const now = getNowInBusinessTimezone();
    const sql = `
      INSERT INTO audit_logs (id, user_id, action, resource_type, resource_id, details, ip_address, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `;
    const params = [
      id,
      data.user_id || null,
      data.action,
      data.resource_type || null,
      data.resource_id || null,
      data.details ? JSON.stringify(data.details) : null,
      data.ip_address || null,
      now
    ];

    if (contexto) {
      await resolverTransaccion(contexto)(sql, params);
    } else {
      await query(sql, params);
    }
  }

  static async getLatest(limit: number = 100): Promise<Record<string, unknown>[]> {
    return await query<Record<string, unknown>[]>(
      `
      SELECT a.*, u.nick as usuario_nick, u.nombre as usuario_nombre
      FROM audit_logs a
      LEFT JOIN usuarios u
        ON a.user_id =
           u.id_usuario
      ORDER BY a.created_at DESC
      LIMIT ?
    `,
      [limit]
    );
  }
}
