const Service = require('../models/Service.model');
const ApiResponse = require('../utils/ApiResponse');
const asyncHandler = require('../utils/asyncHandler');
const ApiError = require('../utils/ApiError');

const ALLOWED_SERVICE_SORT = new Set(['sortOrder', 'name', 'price', 'createdAt', 'category']);
const ALLOWED_SERVICE_FIELDS = [
  'name',
  'description',
  'category',
  'price',
  'minPrice',
  'duration',
  'features',
  'images',
  'includes',
  'deliveryTime',
  'isActive',
  'sortOrder',
  'tags'
];

const pickServiceFields = (body) => {
  const data = {};
  for (const field of ALLOWED_SERVICE_FIELDS) {
    if (body && body[field] !== undefined) {
      data[field] = body[field];
    }
  }
  return data;
};

// Create service
exports.createService = asyncHandler(async (req, res, next) => {
  const serviceData = {
    ...pickServiceFields(req.body),
    createdBy: req.user.id
  };

  const newService = await Service.create(serviceData);

  res.status(201).json(
    ApiResponse.created(newService, 'Service created successfully')
  );
});

// Get all services
exports.getAllServices = asyncHandler(async (req, res, next) => {
  const { category, sortBy = 'sortOrder', includeInactive } = req.query;
  const page = Math.max(1, parseInt(req.query.page, 10) || 1);
  const limit = Math.min(100, Math.max(1, parseInt(req.query.limit, 10) || 100));
  const safeSortBy = ALLOWED_SERVICE_SORT.has(String(sortBy)) ? String(sortBy) : 'sortOrder';

  const filter = {};
  const isAdmin = Boolean(req.user && req.user.role === 'admin');
  if (!(isAdmin && includeInactive === 'true')) {
    filter.isActive = true;
  }
  if (typeof category === 'string' && category) {
    filter.category = category;
  }

  const skip = (page - 1) * limit;

  const services = await Service.find(filter)
    .sort({ [safeSortBy]: 1, name: 1 })
    .skip(skip)
    .limit(limit)
    .select('name description category price minPrice duration features images includes deliveryTime tags isActive sortOrder');

  const total = await Service.countDocuments(filter);

  res.status(200).json(
    ApiResponse.success({
      services,
      pagination: {
        page,
        limit,
        total,
        pages: Math.ceil(total / limit)
      }
    }, 'Services retrieved successfully')
  );
});

// Get service by ID
exports.getServiceById = asyncHandler(async (req, res, next) => {
  const service = await Service.findById(req.params.id);

  if (!service) {
    return next(new ApiError(404, 'Service not found'));
  }

  res.status(200).json(
    ApiResponse.success(service, 'Service retrieved successfully')
  );
});

// Update service
exports.updateService = asyncHandler(async (req, res, next) => {
  const service = await Service.findByIdAndUpdate(
    req.params.id,
    pickServiceFields(req.body),
    { new: true, runValidators: true }
  );

  if (!service) {
    return next(new ApiError(404, 'Service not found'));
  }

  res.status(200).json(
    ApiResponse.success(service, 'Service updated successfully')
  );
});

// Delete service
exports.deleteService = asyncHandler(async (req, res, next) => {
  const service = await Service.findByIdAndDelete(req.params.id);

  if (!service) {
    return next(new ApiError(404, 'Service not found'));
  }

  res.status(200).json(
    ApiResponse.success(null, 'Service deleted successfully')
  );
});

// Toggle service active status
exports.toggleServiceActive = asyncHandler(async (req, res, next) => {
  const service = await Service.findById(req.params.id);

  if (!service) {
    return next(new ApiError(404, 'Service not found'));
  }

  service.isActive = !service.isActive;
  await service.save();

  res.status(200).json(
    ApiResponse.success(service, `Service ${service.isActive ? 'activated' : 'deactivated'} successfully`)
  );
});

// Get service categories
exports.getServiceCategories = asyncHandler(async (req, res, next) => {
  const categories = await Service.distinct('category', { isActive: true });

  res.status(200).json(
    ApiResponse.success(categories, 'Service categories retrieved successfully')
  );
});
