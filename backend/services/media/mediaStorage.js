// Image storage for salon applications (Cloudinary).
//
// Everything goes through `driver`, so tests (and a future storage provider)
// can replace it without touching the services. Private verification images
// are stored as Cloudinary "authenticated" assets: they have no public URL and
// can only be read by the server, which streams them to an authorised user.

const FOLDER = "trimly/salon-applications";

// The first bytes of a file say what it really is, whatever its name or
// declared type claims.
export const detectImageType = (buffer) => {
  if (!Buffer.isBuffer(buffer) || buffer.length < 12) return null;
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return { format: "jpg", mime: "image/jpeg" };
  }
  if (
    buffer.subarray(0, 8).equals(
      Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    )
  ) {
    return { format: "png", mime: "image/png" };
  }
  if (
    buffer.subarray(0, 4).toString("ascii") === "RIFF" &&
    buffer.subarray(8, 12).toString("ascii") === "WEBP"
  ) {
    return { format: "webp", mime: "image/webp" };
  }
  return null;
};

export const isMediaConfigured = () =>
  Boolean(
    process.env.CLOUDINARY_CLOUD_NAME &&
      process.env.CLOUDINARY_API_KEY &&
      process.env.CLOUDINARY_API_SECRET,
  );

const loadCloudinary = async () => (await import("../../config/cloudinary.js")).default;

export const driver = {
  async upload(buffer, { applicationId, purpose, isPrivate }) {
    const cloudinary = await loadCloudinary();
    return new Promise((resolve, reject) => {
      const stream = cloudinary.uploader.upload_stream(
        {
          folder: `${FOLDER}/${applicationId}/${purpose.toLowerCase()}`,
          resource_type: "image",
          type: isPrivate ? "authenticated" : "upload",
          allowed_formats: ["jpg", "png", "webp"],
        },
        (error, result) => {
          if (error) return reject(error);
          resolve({
            publicId: result.public_id,
            format: result.format,
            bytes: result.bytes,
            url: isPrivate ? null : result.secure_url,
          });
        },
      );
      stream.end(buffer);
    });
  },

  async destroy({ publicId, isPrivate }) {
    const cloudinary = await loadCloudinary();
    await cloudinary.uploader.destroy(publicId, {
      resource_type: "image",
      type: isPrivate ? "authenticated" : "upload",
      invalidate: true,
    });
  },

  // Reads an image on the server. The signed address is never sent to a client.
  async read({ publicId, format, isPrivate, url }) {
    let address = url;
    if (isPrivate) {
      const cloudinary = await loadCloudinary();
      address = cloudinary.url(publicId, {
        resource_type: "image",
        type: "authenticated",
        sign_url: true,
        secure: true,
        format,
      });
    }
    const response = await fetch(address);
    if (!response.ok) throw new Error("MEDIA_READ_FAILED");
    return {
      buffer: Buffer.from(await response.arrayBuffer()),
      contentType: response.headers.get("content-type") || "application/octet-stream",
    };
  },
};

export const uploadImage = (buffer, options) => driver.upload(buffer, options);
export const readImage = (photo) => driver.read(photo);

// Best effort: a failed delete must never undo a saved change.
export const destroyImage = async (photo) => {
  try {
    await driver.destroy(photo);
  } catch (error) {
    console.error("[media] could not delete image:", error?.message || error);
  }
};
