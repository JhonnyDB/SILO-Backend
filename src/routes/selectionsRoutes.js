const express = require('express');
const router = express.Router();
const { getUserById, getProviderById, getMaterialById } = require('../controllers/selectionsController');

router.get('/user/:id_usuario', getUserById);
router.get('/provider/:id_proveedor', getProviderById);
router.get('/material/:id_material', getMaterialById);

module.exports = router;
