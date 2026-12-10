export type SidebarItem = 'overview' | 'branding' | 'form-builder' | 'responses' | 'display' | 'office-use' | 'feedback-report';
export type FormBuilderTab = 'service-feedback' | 'additional-details' | 'page-merge' | 'language' | 'departments';

export interface BrandingSettings {
  logo: string;
  hospitalName: string;
  address: string;
  contactNumber: string;
  email: string;
}

export interface AdminDashboardProps {
  onClose: () => void;
  onLogout: () => void;
  onBrandingUpdate: (branding: BrandingSettings) => void;
  onQuestionsChange?: (questions: any[]) => void;
  onYesNoQuestionsChange?: (questions: any[]) => void;
  onDepartmentsChange?: (departments: any[]) => void;
  onLayoutModeChange?: (mode: '1-column' | '2-column') => void;
  onCombinePagesChange?: (combine: boolean) => void;
  currentBranding: BrandingSettings;
}

export type SortField = 'date' | 'uhid' | 'patientName' | 'overallRating';
export type SortDirection = 'asc' | 'desc';
