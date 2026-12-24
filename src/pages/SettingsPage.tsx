import React, { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { Save, Upload } from 'lucide-react';
import { useAuth } from '@/contexts/AuthContext';
import { updateBusinessSettings } from '@/services/api';
import { requireSupabase } from '@/lib/supabase';

export function SettingsPage() {
  const { isConfigured, settings, refreshSettings } = useAuth();
  const [businessName, setBusinessName] = useState(settings?.business_name || 'Maha Amritham');
  const [tagline, setTagline] = useState(settings?.tagline || 'Nutritious Veg Meals for Our Elders');
  const [phone, setPhone] = useState(settings?.phone || '');
  const [email, setEmail] = useState(settings?.email || '');
  const [address, setAddress] = useState(settings?.address || '');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (settings) {
      setBusinessName(settings.business_name);
      setTagline(settings.tagline);
      setPhone(settings.phone || '');
      setEmail(settings.email || '');
      setAddress(settings.address || '');
    }
  }, [settings]);

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!businessName.trim()) {
      toast.error('Business name is required.');
      return;
    }
    setSaving(true);
    try {
      await updateBusinessSettings(settings?.id, {
        business_name: businessName.trim(),
        tagline: tagline.trim() || 'Nutritious Veg Meals for Our Elders',
        phone: phone || null,
        email: email || null,
        address: address || null,
      });
      await refreshSettings();
      toast.success('Business settings updated.');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to update settings');
    } finally {
      setSaving(false);
    }
  };

  const handleLogoUpload = async (file: File) => {
    try {
      const sb = requireSupabase();
      const ext = file.name.split('.').pop() || 'png';
      const path = `logo-${Date.now()}.${ext}`;
      const { error } = await sb.storage.from('branding').upload(path, file);
      if (error) throw error;
      const { data } = sb.storage.from('branding').getPublicUrl(path);
      await updateBusinessSettings(settings?.id, { logo_url: data.publicUrl });
      await refreshSettings();
      toast.success('Company logo updated.');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to upload logo');
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-serif text-2xl font-bold text-forest">Settings</h1>
        <p className="text-sm text-ink-muted">
          Configure Maha Amritham business profile and branding.
        </p>
      </div>

      <form
        onSubmit={handleSaveSettings}
        className="max-w-2xl space-y-4 rounded-2xl border border-ivory-200 bg-white p-6 shadow-card"
      >
        <h2 className="font-serif text-lg font-bold text-forest">Business Profile</h2>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <label className="mb-1 block text-xs font-medium">Business Name</label>
            <input
              type="text"
              value={businessName}
              onChange={(e) => setBusinessName(e.target.value)}
              className="w-full rounded-xl border border-ivory-200 px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium">Tagline</label>
            <input
              type="text"
              value={tagline}
              onChange={(e) => setTagline(e.target.value)}
              className="w-full rounded-xl border border-ivory-200 px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium">Phone</label>
            <input
              type="text"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              className="w-full rounded-xl border border-ivory-200 px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium">Email</label>
            <input
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="w-full rounded-xl border border-ivory-200 px-3 py-2 text-sm"
            />
          </div>
        </div>

        <div>
          <label className="mb-1 block text-xs font-medium">Address</label>
          <textarea
            rows={2}
            value={address}
            onChange={(e) => setAddress(e.target.value)}
            className="w-full rounded-xl border border-ivory-200 px-3 py-2 text-sm"
          />
        </div>

        <div>
          <label className="mb-1 block text-xs font-medium">Company Logo</label>
          <label className="flex cursor-pointer items-center gap-2 rounded-xl border border-dashed border-ivory-200 bg-ivory-50 px-3 py-2 text-xs text-ink-muted hover:bg-ivory">
            <Upload className="h-4 w-4 text-forest" />
            <span>Upload Logo Asset</span>
            <input
              type="file"
              accept="image/*"
              className="hidden"
              onChange={(e) => e.target.files?.[0] && handleLogoUpload(e.target.files[0])}
            />
          </label>
        </div>

        <button
          type="submit"
          disabled={saving || !isConfigured}
          className="inline-flex items-center gap-2 rounded-xl bg-forest px-5 py-2.5 text-sm font-semibold text-white hover:bg-forest-700 disabled:opacity-50"
        >
          <Save className="h-4 w-4" /> {saving ? 'Saving...' : 'Save Settings'}
        </button>
      </form>
    </div>
  );
}
