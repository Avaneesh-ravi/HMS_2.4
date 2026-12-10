import React from 'react';
import { X, Lock, CheckCircle2, Loader2 } from 'lucide-react';
import { OfficeUseData } from '../../../types';

interface OfficeUseModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSave: () => Promise<void>;
  data: OfficeUseData;
  setData: React.Dispatch<React.SetStateAction<OfficeUseData>>;
  isSaving: boolean;
  response: any;
}

export const OfficeUseModal: React.FC<OfficeUseModalProps> = ({
  isOpen,
  onClose,
  onSave,
  data,
  setData,
  isSaving,
  response
}) => {
  if (!isOpen || !response) return null;

  return (
    <div
      className="fixed inset-0 bg-black/65 flex items-center justify-center z-[99999] p-4 no-print"
      onClick={(e) => {
        if (e.target === e.currentTarget && !isSaving) onClose();
      }}
    >
      <div className="bg-white rounded-2xl shadow-2xl max-w-[560px] w-full max-h-[90vh] overflow-y-auto">
        <div className="sticky top-0 bg-white border-b border-gray-100 px-5 py-4 flex items-center justify-between rounded-t-2xl z-10">
          <div className="flex items-center gap-2">
            <div className="w-8 h-8 bg-red-100 rounded-lg flex items-center justify-center text-red-600">
              <Lock className="w-4 h-4" />
            </div>
            <div>
              <h3 className="text-base font-bold text-gray-900">For Office Use Only</h3>
              <p className="text-sm text-gray-500 mt-0.5">
                {response.patientName} — {response.uhid}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={isSaving}
            className="p-1.5 hover:bg-gray-100 rounded-lg transition-colors text-gray-400 hover:text-gray-600 cursor-pointer disabled:opacity-50"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-5 flex flex-col gap-3.5">
          <div>
            <label className="block text-xs font-semibold text-gray-600 uppercase tracking-wider mb-1">
              Review of the Complaint
            </label>
            <textarea
              value={data.reviewOfComplaint}
              onChange={(e) => setData({ ...data, reviewOfComplaint: e.target.value })}
              rows={2}
              placeholder="Describe the complaint / feedback review..."
              className="w-full px-3 py-2 border border-gray-200 rounded-lg text-sm focus:ring-2 focus:ring-teal-500 focus:border-transparent outline-none resize-none"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-gray-600 uppercase tracking-wider mb-1">
              Date of Review
            </label>
            <input
              type="date"
              value={data.dateOfReview}
              onChange={(e) => setData({ ...data, dateOfReview: e.target.value })}
              className="w-full px-3 py-2 border border-gray-200 rounded-lg text-sm focus:ring-2 focus:ring-teal-500 focus:border-transparent outline-none"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-gray-600 uppercase tracking-wider mb-1">
              Corrective Action
            </label>
            <textarea
              value={data.correctiveAction}
              onChange={(e) => setData({ ...data, correctiveAction: e.target.value })}
              rows={2}
              placeholder="Immediate action taken to resolve the issue..."
              className="w-full px-3 py-2 border border-gray-200 rounded-lg text-sm focus:ring-2 focus:ring-teal-500 focus:border-transparent outline-none resize-none"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-gray-600 uppercase tracking-wider mb-1">
              Preventive Action
            </label>
            <textarea
              value={data.preventiveAction}
              onChange={(e) => setData({ ...data, preventiveAction: e.target.value })}
              rows={2}
              placeholder="Steps to prevent recurrence..."
              className="w-full px-3 py-2 border border-gray-200 rounded-lg text-sm focus:ring-2 focus:ring-teal-500 focus:border-transparent outline-none resize-none"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-gray-600 uppercase tracking-wider mb-1">
              Incharge Name / பொறுப்பாளர் பெயர்
            </label>
            <input
              type="text"
              value={data.inchargeName}
              onChange={(e) => setData({ ...data, inchargeName: e.target.value })}
              placeholder="Name of reviewing officer / Quality Manager"
              className="w-full px-3 py-2 border border-gray-200 rounded-lg text-sm focus:ring-2 focus:ring-teal-500 focus:border-transparent outline-none"
            />
          </div>
        </div>

        <div className="px-5 py-3 bg-slate-50 border-t border-gray-100 flex items-center justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            disabled={isSaving}
            className="px-4 py-2 text-gray-600 rounded-lg hover:bg-gray-100 text-sm font-semibold transition-colors cursor-pointer disabled:opacity-50"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={onSave}
            disabled={isSaving}
            className="px-6 py-2 bg-[#0D9488] hover:opacity-90 text-white rounded-lg text-sm font-semibold transition-opacity flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
          >
            {isSaving ? <Loader2 className="w-4 h-4 animate-spin" /> : <CheckCircle2 className="w-4 h-4" />}
            <span>{isSaving ? 'Saving...' : 'Save & Mark Resolved'}</span>
          </button>
        </div>
      </div>
    </div>
  );
};
