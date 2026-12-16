export type AppModuleId =
  | 'dashboard'
  | 'customers'
  | 'projects'
  | 'workers'
  | 'visits'
  | 'quotation'
  | 'agreement'
  | 'followups'
  | 'documents'
  | 'knowledge'
  | 'doctor'
  | 'design'
  | 'history'
  | 'activities'
  | 'settings';

export interface ModuleColorMeta {
  id: AppModuleId;
  title: string;
  subtitle: string;
  accentCssVar: string;
  accentHexDark: string;
  accentHexLight: string;
  badgeClass: string;
  iconBoxClass: string;
  activeNavClass: string;
  gradientClass: string;
}

export const MODULE_THEME: Record<AppModuleId, ModuleColorMeta> = {
  dashboard: {
    id: 'dashboard',
    title: 'Dashboard',
    subtitle: 'Executive overview & live business activity',
    accentCssVar: 'var(--cc-blue)',
    accentHexDark: '#1677FF',
    accentHexLight: '#1769E8',
    badgeClass: 'text-[#1769E8] dark:text-[#00CFFF] bg-[#1769E8]/10 dark:bg-[#1677FF]/15',
    iconBoxClass:
      'bg-[#1769E8]/12 text-[#1769E8] dark:bg-[#1677FF]/18 dark:text-[#00CFFF] border border-[#1769E8]/20 dark:border-[#1677FF]/30',
    activeNavClass:
      'bg-[#1769E8]/12 text-[#1769E8] dark:bg-[#1677FF]/20 dark:text-[#F5F7FC] border-[#1769E8]/35 dark:border-[#1677FF]/45',
    gradientClass: 'cc-grad-blue',
  },
  customers: {
    id: 'customers',
    title: 'Customers',
    subtitle: 'Client profiles, contacts & project history',
    accentCssVar: 'var(--cc-cyan)',
    accentHexDark: '#00CFFF',
    accentHexLight: '#008FAE',
    badgeClass: 'text-[#008FAE] dark:text-[#00CFFF] bg-[#008FAE]/10 dark:bg-[#00CFFF]/15',
    iconBoxClass:
      'bg-[#008FAE]/12 text-[#008FAE] dark:bg-[#00CFFF]/18 dark:text-[#00CFFF] border border-[#008FAE]/25 dark:border-[#00CFFF]/30',
    activeNavClass:
      'bg-[#008FAE]/12 text-[#008FAE] dark:bg-[#00CFFF]/18 dark:text-[#F5F7FC] border-[#008FAE]/35 dark:border-[#00CFFF]/45',
    gradientClass: 'cc-grad-blue',
  },
  projects: {
    id: 'projects',
    title: 'Projects',
    subtitle: 'Site builds, linked quotations & active status',
    accentCssVar: 'var(--cc-emerald)',
    accentHexDark: '#00BFA5',
    accentHexLight: '#008C72',
    badgeClass: 'text-[#008C72] dark:text-[#27C98A] bg-[#008C72]/10 dark:bg-[#00BFA5]/15',
    iconBoxClass:
      'bg-[#008C72]/12 text-[#008C72] dark:bg-[#00BFA5]/18 dark:text-[#27C98A] border border-[#008C72]/25 dark:border-[#00BFA5]/30',
    activeNavClass:
      'bg-[#008C72]/12 text-[#008C72] dark:bg-[#00BFA5]/18 dark:text-[#F5F7FC] border-[#008C72]/35 dark:border-[#00BFA5]/45',
    gradientClass: 'cc-grad-emerald',
  },
  workers: {
    id: 'workers',
    title: 'Worker Contact Book',
    subtitle: 'Tradesmen, engineers, rates & assignments',
    accentCssVar: 'var(--cc-amber)',
    accentHexDark: '#FF941F',
    accentHexLight: '#D97706',
    badgeClass: 'text-[#D97706] dark:text-[#FFB547] bg-[#D97706]/10 dark:bg-[#FF941F]/15',
    iconBoxClass:
      'bg-[#D97706]/12 text-[#D97706] dark:bg-[#FF941F]/18 dark:text-[#FFB547] border border-[#D97706]/25 dark:border-[#FF941F]/30',
    activeNavClass:
      'bg-[#D97706]/12 text-[#D97706] dark:bg-[#FF941F]/18 dark:text-[#F5F7FC] border-[#D97706]/35 dark:border-[#FF941F]/45',
    gradientClass: 'cc-grad-amber',
  },
  visits: {
    id: 'visits',
    title: 'Site Visits',
    subtitle: 'Inspections, measurements & site notes',
    accentCssVar: 'var(--cc-purple)',
    accentHexDark: '#8B35FF',
    accentHexLight: '#7139D6',
    badgeClass: 'text-[#7139D6] dark:text-[#C49BFF] bg-[#7139D6]/10 dark:bg-[#8B35FF]/15',
    iconBoxClass:
      'bg-[#7139D6]/12 text-[#7139D6] dark:bg-[#8B35FF]/18 dark:text-[#C49BFF] border border-[#7139D6]/25 dark:border-[#8B35FF]/30',
    activeNavClass:
      'bg-[#7139D6]/12 text-[#7139D6] dark:bg-[#8B35FF]/18 dark:text-[#F5F7FC] border-[#7139D6]/35 dark:border-[#8B35FF]/45',
    gradientClass: 'cc-grad-purple',
  },
  quotation: {
    id: 'quotation',
    title: 'Quotations',
    subtitle: 'Bilingual checklist, BOQ & official documents',
    accentCssVar: 'var(--cc-blue)',
    accentHexDark: '#1677FF',
    accentHexLight: '#1769E8',
    badgeClass: 'text-[#1769E8] dark:text-[#66A8FF] bg-[#1769E8]/10 dark:bg-[#1677FF]/15',
    iconBoxClass:
      'bg-[#1769E8]/12 text-[#1769E8] dark:bg-[#1677FF]/18 dark:text-[#66A8FF] border border-[#1769E8]/25 dark:border-[#1677FF]/30',
    activeNavClass:
      'bg-[#1769E8]/12 text-[#1769E8] dark:bg-[#1677FF]/20 dark:text-[#F5F7FC] border-[#1769E8]/35 dark:border-[#1677FF]/45',
    gradientClass: 'cc-grad-blue',
  },
  agreement: {
    id: 'agreement',
    title: 'Agreements',
    subtitle: 'Customer & painter contracts on stamp/A4',
    accentCssVar: 'var(--cc-magenta)',
    accentHexDark: '#E044C8',
    accentHexLight: '#C52C9B',
    badgeClass: 'text-[#C52C9B] dark:text-[#F38CE3] bg-[#C52C9B]/10 dark:bg-[#E044C8]/15',
    iconBoxClass:
      'bg-[#C52C9B]/12 text-[#C52C9B] dark:bg-[#E044C8]/18 dark:text-[#F38CE3] border border-[#C52C9B]/25 dark:border-[#E044C8]/30',
    activeNavClass:
      'bg-[#C52C9B]/12 text-[#C52C9B] dark:bg-[#E044C8]/18 dark:text-[#F5F7FC] border-[#C52C9B]/35 dark:border-[#E044C8]/45',
    gradientClass: 'cc-grad-purple',
  },
  followups: {
    id: 'followups',
    title: 'Follow-ups',
    subtitle: 'Due reminders, calls & action queue',
    accentCssVar: 'var(--cc-amber)',
    accentHexDark: '#FF941F',
    accentHexLight: '#D97706',
    badgeClass: 'text-[#D97706] dark:text-[#FFB547] bg-[#D97706]/10 dark:bg-[#FF941F]/15',
    iconBoxClass:
      'bg-[#D97706]/12 text-[#D97706] dark:bg-[#FF941F]/18 dark:text-[#FFB547] border border-[#D97706]/25 dark:border-[#FF941F]/30',
    activeNavClass:
      'bg-[#D97706]/12 text-[#D97706] dark:bg-[#FF941F]/18 dark:text-[#F5F7FC] border-[#D97706]/35 dark:border-[#FF941F]/45',
    gradientClass: 'cc-grad-amber',
  },
  documents: {
    id: 'documents',
    title: 'Central Documents',
    subtitle: 'Files, PDFs, photos & linked records',
    accentCssVar: 'var(--cc-purple)',
    accentHexDark: '#8B35FF',
    accentHexLight: '#7139D6',
    badgeClass: 'text-[#7139D6] dark:text-[#C49BFF] bg-[#7139D6]/10 dark:bg-[#8B35FF]/15',
    iconBoxClass:
      'bg-[#7139D6]/12 text-[#7139D6] dark:bg-[#8B35FF]/18 dark:text-[#C49BFF] border border-[#7139D6]/25 dark:border-[#8B35FF]/30',
    activeNavClass:
      'bg-[#7139D6]/12 text-[#7139D6] dark:bg-[#8B35FF]/18 dark:text-[#F5F7FC] border-[#7139D6]/35 dark:border-[#8B35FF]/45',
    gradientClass: 'cc-grad-purple',
  },
  knowledge: {
    id: 'knowledge',
    title: 'Knowledge Library',
    subtitle: 'Indexed technical PDFs, BN/EN guides & page search',
    accentCssVar: 'var(--cc-emerald)',
    accentHexDark: '#00BFA5',
    accentHexLight: '#008C72',
    badgeClass: 'text-[#008C72] dark:text-[#27C98A] bg-[#008C72]/10 dark:bg-[#00BFA5]/15',
    iconBoxClass:
      'bg-[#008C72]/12 text-[#008C72] dark:bg-[#00BFA5]/18 dark:text-[#27C98A] border border-[#008C72]/25 dark:border-[#00BFA5]/30',
    activeNavClass:
      'bg-[#008C72]/12 text-[#008C72] dark:bg-[#00BFA5]/18 dark:text-[#F5F7FC] border-[#008C72]/35 dark:border-[#00BFA5]/45',
    gradientClass: 'cc-grad-emerald',
  },
  doctor: {
    id: 'doctor',
    title: 'AI Building Doctor',
    subtitle: 'Evidence-grounded field diagnostics with page citations',
    accentCssVar: 'var(--cc-cyan)',
    accentHexDark: '#00CFFF',
    accentHexLight: '#008FAE',
    badgeClass: 'text-[#008FAE] dark:text-[#00CFFF] bg-[#008FAE]/10 dark:bg-[#00CFFF]/15',
    iconBoxClass:
      'bg-[#008FAE]/12 text-[#008FAE] dark:bg-[#00CFFF]/18 dark:text-[#00CFFF] border border-[#008FAE]/25 dark:border-[#00CFFF]/30',
    activeNavClass:
      'bg-[#008FAE]/12 text-[#008FAE] dark:bg-[#00CFFF]/18 dark:text-[#F5F7FC] border-[#008FAE]/35 dark:border-[#00CFFF]/45',
    gradientClass: 'cc-grad-blue',
  },
  design: {
    id: 'design',
    title: 'Design Library',
    subtitle: 'Google Drive 10-folder creative workspace',
    accentCssVar: 'var(--cc-magenta)',
    accentHexDark: '#E044C8',
    accentHexLight: '#C52C9B',
    badgeClass: 'text-[#C52C9B] dark:text-[#F38CE3] bg-[#C52C9B]/10 dark:bg-[#E044C8]/15',
    iconBoxClass:
      'bg-[#C52C9B]/12 text-[#C52C9B] dark:bg-[#E044C8]/18 dark:text-[#F38CE3] border border-[#C52C9B]/25 dark:border-[#E044C8]/30',
    activeNavClass:
      'bg-[#C52C9B]/12 text-[#C52C9B] dark:bg-[#E044C8]/18 dark:text-[#F5F7FC] border-[#C52C9B]/35 dark:border-[#E044C8]/45',
    gradientClass: 'cc-grad-purple',
  },
  history: {
    id: 'history',
    title: 'Saved History',
    subtitle: 'Versioned quotations & signed agreements',
    accentCssVar: 'var(--cc-blue)',
    accentHexDark: '#1677FF',
    accentHexLight: '#1769E8',
    badgeClass: 'text-[#1769E8] dark:text-[#00CFFF] bg-[#1769E8]/10 dark:bg-[#1677FF]/15',
    iconBoxClass:
      'bg-[#1769E8]/12 text-[#1769E8] dark:bg-[#1677FF]/18 dark:text-[#00CFFF] border border-[#1769E8]/25 dark:border-[#1677FF]/30',
    activeNavClass:
      'bg-[#1769E8]/12 text-[#1769E8] dark:bg-[#1677FF]/20 dark:text-[#F5F7FC] border-[#1769E8]/35 dark:border-[#1677FF]/45',
    gradientClass: 'cc-grad-blue',
  },
  activities: {
    id: 'activities',
    title: 'Activities Hub',
    subtitle: 'Visits, follow-ups, quotations & agreements',
    accentCssVar: 'var(--cc-cyan)',
    accentHexDark: '#00CFFF',
    accentHexLight: '#008FAE',
    badgeClass: 'text-[#008FAE] dark:text-[#00CFFF] bg-[#008FAE]/10 dark:bg-[#00CFFF]/15',
    iconBoxClass:
      'bg-[#008FAE]/12 text-[#008FAE] dark:bg-[#00CFFF]/18 dark:text-[#00CFFF] border border-[#008FAE]/25 dark:border-[#00CFFF]/30',
    activeNavClass:
      'bg-[#008FAE]/12 text-[#008FAE] dark:bg-[#00CFFF]/18 dark:text-[#F5F7FC] border-[#008FAE]/35 dark:border-[#00CFFF]/45',
    gradientClass: 'cc-grad-blue',
  },
  settings: {
    id: 'settings',
    title: 'Settings',
    subtitle: 'Appearance, forms, Google Drive & backup',
    accentCssVar: 'var(--cc-text-2)',
    accentHexDark: '#8492A8',
    accentHexLight: '#526078',
    badgeClass: 'text-[var(--cc-text-2)] bg-[var(--cc-surface-2)]',
    iconBoxClass:
      'bg-[var(--cc-surface-2)] text-[var(--cc-text-2)] border border-[var(--cc-border)]',
    activeNavClass:
      'bg-[var(--cc-elevated)] text-[var(--cc-text)] border-[var(--cc-border)]',
    gradientClass: 'cc-grad-aurora',
  },
};
