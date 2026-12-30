import { Request, Response } from "express";
import { prisma } from "../config/prisma";

// GET /api/addresses
export const getAddresses = async (req: Request, res: Response) => {
  try {
    const addresses = await prisma.address.findMany({
      where: { userId: req.user!.userId },
      orderBy: [
        { isDefault: "desc" },
        { createdAt: "desc" }
      ]
    });

    return res.status(200).json({
      success: true,
      addresses
    });
  } catch (error) {
    console.error("Get addresses error:", error);
    return res.status(500).json({
      success: false,
      message: "Internal server error"
    });
  }
};

// POST /api/addresses
export const createAddress = async (req: Request, res: Response) => {
  try {
    const { label, line1, city, pincode, isDefault , latitude , longitude} = req.body;

    if (
      typeof label !== "string" || !label.trim() ||
      typeof line1 !== "string" || !line1.trim() ||
      typeof city !== "string" || !city.trim() ||
      typeof pincode !== "string" || !pincode.trim()
    ) {
      return res.status(400).json({
        success: false,
        message: "Label, line1, city and pincode are required"
      });
    }

    if (isDefault !== undefined && typeof isDefault !== "boolean") {
      return res.status(400).json({
        success: false,
        message: "isDefault must be a boolean"
      });
    }
    if (
  (latitude !== undefined && (
    typeof latitude !== "number" ||
    !Number.isFinite(latitude) ||
    latitude < -90 ||
    latitude > 90
  )) ||
  (longitude !== undefined && (
    typeof longitude !== "number" ||
    !Number.isFinite(longitude) ||
    longitude < -180 ||
    longitude > 180
  ))
) {
  return res.status(400).json({
    success: false,
    message: "Invalid address coordinates"
  });
}

if ((latitude === undefined) !== (longitude === undefined)) {
  return res.status(400).json({
    success: false,
    message: "Both latitude and longitude are required together"
  });
}

    const userId = req.user!.userId;

    const address = await prisma.$transaction(async (tx) => {
      const existingCount = await tx.address.count({
        where: { userId }
      });

      const shouldBeDefault = isDefault === true || existingCount === 0;

      if (shouldBeDefault) {
        await tx.address.updateMany({
          where: { userId, isDefault: true },
          data: { isDefault: false }
        });
      }

      return tx.address.create({
        data: {
  userId,
  label: label.trim(),
  line1: line1.trim(),
  city: city.trim(),
  pincode: pincode.trim(),
  latitude: latitude ?? null,
  longitude: longitude ?? null,
  isDefault: shouldBeDefault
}
      });
    });

    return res.status(201).json({
      success: true,
      message: "Address created successfully",
      address
    });
  } catch (error) {
    console.error("Create address error:", error);
    return res.status(500).json({
      success: false,
      message: "Internal server error"
    });
  }
};

// PUT /api/addresses/:id
export const updateAddress = async (req: Request, res: Response) => {
  try {
    const id = req.params.id;

    if (typeof id !== "string" || !id.trim()) {
      return res.status(400).json({
        success: false,
        message: "Invalid address ID"
      });
     }


    const { label, line1, city, pincode, isDefault , latitude , longitude} = req.body;
    const userId = req.user!.userId;

    const data: {
      label?: string;
      line1?: string;
      city?: string;
      pincode?: string;
      latitude?: number | null;
      longitude?: number | null;
      isDefault?: boolean;
    } = {};

    for (const [key, value] of Object.entries({
      label, line1, city, pincode
    })) {
      if (value !== undefined) {
        if (typeof value !== "string" || !value.trim()) {
          return res.status(400).json({
            success: false,
            message: `${key} must be a non-empty string`
          });
        }
        data[key as "label" | "line1" | "city" | "pincode"] = value.trim();
      }
    }

    if (isDefault !== undefined && typeof isDefault !== "boolean") {
      return res.status(400).json({
        success: false,
        message: "isDefault must be a boolean"
      });
    }
  
    if (
  (latitude !== undefined && (
    typeof latitude !== "number" ||
    !Number.isFinite(latitude) ||
    latitude < -90 ||
    latitude > 90
  )) ||
  (longitude !== undefined && (
    typeof longitude !== "number" ||
    !Number.isFinite(longitude) ||
    longitude < -180 ||
    longitude > 180
  ))
) {
  return res.status(400).json({
    success: false,
    message: "Invalid address coordinates"
  });
}

if ((latitude === undefined) !== (longitude === undefined)) {
  return res.status(400).json({
    success: false,
    message: "Both latitude and longitude are required together"
  });
}

if (latitude !== undefined && longitude !== undefined) {
  data.latitude = latitude;
  data.longitude = longitude;
}

    if (Object.keys(data).length === 0) {
      return res.status(400).json({
        success: false,
        message: "No valid fields provided"
      });
    }

    const updated = await prisma.$transaction(async (tx) => {
      const existing = await tx.address.findFirst({
        where: { id, userId }
      });

      if (!existing) return null;

      if (isDefault === false && existing.isDefault) {
        throw new Error("CANNOT_UNSET_DEFAULT");
      }

      if (isDefault === true) {
        await tx.address.updateMany({
          where: { userId, isDefault: true },
          data: { isDefault: false }
        });
        data.isDefault = true;
      }

      const result = await tx.address.updateMany({
        where: { id, userId },
        data
      });

      if (result.count === 0) return null;

      return tx.address.findFirst({
        where: { id, userId }
      });
    });

    if (!updated) {
      return res.status(404).json({
        success: false,
        message: "Address not found"
      });
    }

    return res.status(200).json({
      success: true,
      message: "Address updated successfully",
      address: updated
    });
  } catch (error) {
    if (error instanceof Error && error.message === "CANNOT_UNSET_DEFAULT") {
      return res.status(400).json({
        success: false,
        message: "Choose another default address before unsetting this one"
      });
    }

    console.error("Update address error:", error);
    return res.status(500).json({
      success: false,
      message: "Internal server error"
    });
  }
};

// DELETE /api/addresses/:id
export const deleteAddress = async (req: Request, res: Response) => {
  try {
    const id = req.params.id;

    if (typeof id !== "string" || !id.trim()) {
      return res.status(400).json({
        success: false,
        message: "Invalid address ID"
    });
  }


    const userId = req.user!.userId;

    const deleted = await prisma.$transaction(async (tx) => {
      const existing = await tx.address.findFirst({
        where: { id, userId }
      });

      if (!existing) return null;

      await tx.address.deleteMany({
        where: { id, userId }
      });

      if (existing.isDefault) {
        const nextAddress = await tx.address.findFirst({
          where: { userId },
          orderBy: { createdAt: "asc" }
        });

        if (nextAddress) {
          await tx.address.update({
            where: { id: nextAddress.id },
            data: { isDefault: true }
          });
        }
      }

      return existing;
    });

    if (!deleted) {
      return res.status(404).json({
        success: false,
        message: "Address not found"
      });
    }

    return res.status(200).json({
      success: true,
      message: "Address deleted successfully"
    });
  } catch (error) {
    console.error("Delete address error:", error);
    return res.status(500).json({
      success: false,
      message: "Internal server error"
    });
  }
};
