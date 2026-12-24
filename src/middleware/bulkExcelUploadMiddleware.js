
import multer from "multer";
import path from "path";

const storage = multer.memoryStorage();

const fileFilter = (req, file, cb) => {
  const ext = path.extname(file.originalname).toLowerCase();

  if (ext === ".xlsx" || ext === ".xls" || ext === ".csv") {
    return cb(null, true);
  }

  cb(new Error("Only Excel or CSV files (.xlsx, .xls, .csv) are allowed"));
};

const bulkExcelUpload = multer({
  storage,
  fileFilter,
  limits: {
    // Workbooks with photos pasted into cells can get large, so
    // allow more than a data-only sheet.
    fileSize: 50 * 1024 * 1024,
  },
});

export default bulkExcelUpload;
