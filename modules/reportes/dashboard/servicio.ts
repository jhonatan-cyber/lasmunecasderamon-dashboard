import { StatsRepository } from '@/modules/reportes/dashboard/repositorio';
import type { DashboardAlcance } from '@/modules/reportes/dashboard/alcance';

/**
 * Servicio del panel: expone lo que consume una ruta. Las consultas que no
 * tienen ruta (alertas, pendientes, insights, actividad y habitaciones) se
 * leen directo del repositorio, asi que aqui no quedan envoltorios muertos.
 */
export class StatsService {
  static async getCajaGeneralStats() {
    return await StatsRepository.getCajaGeneralStats();
  }

  static async getLoggedUsers() {
    return await StatsRepository.getLoggedUsers();
  }

  static async getSalesByMonth(offset: number = 0) {
    return await StatsRepository.getSalesByMonth(offset);
  }

  static async getSalesByWeek(offset: number = 0) {
    return await StatsRepository.getSalesByWeek(offset);
  }

  /**
   * Composite del panel.
   *
   * El alcance decide qué secciones van en la respuesta: `operacional` deja
   * fuera el estado de caja, que es del cajero.
   */
  static async getDashboardComposite(alcance: DashboardAlcance = 'completo') {
    const composite = await StatsRepository.getDashboardComposite();
    if (alcance === 'completo') return composite;
    return { ...composite, cajaStats: null };
  }

  static async getUserDashboardSummary(userId: string, role: string) {
    return await StatsRepository.getUserDashboardSummary(userId, role);
  }
}
