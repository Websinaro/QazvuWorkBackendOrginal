'use strict';
// Unsigned uploads: CLOUDINARY_CLOUD_NAME + CLOUDINARY_UPLOAD_PRESET, no API secret.
// The server does the upload, so the preset name never ships in the app.
// Without both values, photos stay in the database.
module.exports = (cloud = process.env.CLOUDINARY_CLOUD_NAME, preset = process.env.CLOUDINARY_UPLOAD_PRESET) => {
  if (!cloud && !preset) return null;
  if (!/^[\w-]+$/.test(cloud || '') || !preset) throw new Error('Set both CLOUDINARY_CLOUD_NAME and CLOUDINARY_UPLOAD_PRESET');
  return {
    upload: async (data, mime) => {
      const form = new FormData();
      form.append('upload_preset', preset);
      form.append('file', new Blob([data], { type: mime }), 'photo');
      const r = await fetch(`https://api.cloudinary.com/v1_1/${cloud}/image/upload`, { method: 'POST', body: form, signal: AbortSignal.timeout(20000) });
      const out = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(`Cloudinary upload failed (${r.status}) ${out.error?.message || ''}`);
      return { url: out.secure_url, publicId: out.public_id };
    },
  };
};
