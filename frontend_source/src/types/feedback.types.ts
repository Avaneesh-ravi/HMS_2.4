export interface HospitalOption {
  id: number;
  hospitalId?: number;
  hospitalCode?: string;
  slug?: string;
  name: string;
  logo: string | null;
  address: string | null;
  contactNumber: string | null;
  email?: string | null;
}

export interface PatientInfo {
  uhid: string;
  firstName: string;
  lastName: string;
  age: string;
  gender: string;
  mobile: string;
  mobileOtpSent: boolean;
  mobileOtp: string;
  mobileVerified: boolean;
  email: string;
  emailOtpSent: boolean;
  emailOtp: string;
  emailVerified: boolean;
  city: string;
  state: string;
  country: string;
  pincode: string;
  address: string;
  visitType: 'OP' | 'IP' | '';
  opNo: string;
  opDate: Date | null;
  ipNo: string;
  ipDate: Date | null;
  admissionDate: Date | null;
  dischargeDate: Date | null;
}

export interface FeedbackRatings {
  reception: number;
  admission: number;
  billing: number;
  doctor: number;
  nursing: number;
  pharmacy: number;
  lab: number;
  insurance: number;
  food: number;
  physiotherapy: number;
  bloodBank: number;
  cleanliness: number;
  overall: number;
}

export interface Appreciation {
  id: number;
  name: string;
  department: string;
  note: string;
}

export interface WhyChooseUs {
  selfDecision: boolean;
  advertisement: boolean;
  friendsRelatives: boolean;
  corporate: boolean;
  employee: boolean;
  referralDoctor: boolean;
  others: boolean;
}

export interface Question {
  id: string;
  label: string;
  tamilLabel: string;
  ratingMode: 'emoji' | 'star' | string;
  category?: string;
  cardColor?: string;
  backgroundColor?: string;
  icon?: string;
  describeIssueTrigger?: string;
  isDeleted?: boolean;
}

export interface YesNoQuestionItem {
  id: string;
  label: string;
  tamilLabel?: string;
  category?: string;
  describeIssueTrigger?: string;
  describe_issue_trigger?: string;
  backgroundColor?: string;
  isDeleted?: boolean;
}

export interface FeedbackResponse {
  id?: number | string;
  hospital_id?: number;
  departmentId?: number;
  departmentName?: string;
  rawRatings?: any[];
  rawYesNo?: any[];
  uhid: string;
  patientName: string;
  date: string;
  created_at?: string;
  submittedAt?: string;
  overallRating: number;
  consolidatedRating?: number;
  wouldRecommend: boolean;
  ratings: Record<string, number>;
  yesNoAnswers: Record<string, boolean | null>;
  suggestions: string;
  appreciations: Array<{ name: string; department: string; note: string }>;
  visitType: 'OP' | 'IP';
  ipNumber?: string;
  ipDate?: string;
  opNumber?: string;
  opDate?: string;
  admissionDate?: string;
  dischargeDate?: string;
  mobile: string;
  email: string;
  address: string;
  city: string;
  state: string;
  pincode: string;
  country: string;
  whyChooseUs: string[];
  officeUse?: {
    reviewOfComplaint: string;
    dateOfReview: string;
    correctiveAction: string;
    preventiveAction: string;
    inchargeName: string;
    status?: string;
  };
}

export interface RatingQuestionBreakdown {
  id: string;
  label: string;
  tamilLabel?: string;
  category?: string;
  averageScore: number;
  totalRated: number;
  count5: number;
  count4: number;
  count3: number;
  count2: number;
  count1: number;
  pct5: number;
  pct4: number;
  pct3: number;
  pct2: number;
  pct1: number;
  isDeleted?: boolean;
}

export interface YesNoQuestionBreakdown {
  id: string;
  label: string;
  tamilLabel?: string;
  category?: string;
  totalAnswered: number;
  yesCount: number;
  noCount: number;
  yesPercent: number;
  noPercent: number;
  remarks?: any[];
  isDeleted?: boolean;
}

export interface DepartmentReportData {
  departmentName: string;
  totalResponses: number;
  overallAvgRating: number;
  overallYesPercent: number;
  isHospitalOverall?: boolean;
  ratingQuestions: RatingQuestionBreakdown[];
  yesNoQuestions: YesNoQuestionBreakdown[];
}
