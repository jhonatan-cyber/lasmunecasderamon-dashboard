import { StatsRepository } from '@/modules/reportes/dashboard/repositorio';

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

  static async getDashboardComposite() {
    return await StatsRepository.getDashboardComposite();
  }

  static async getUserDashboardSummary(userId: string, role: string) {
    return await StatsRepository.getUserDashboardSummary(userId, role);
  }
}
