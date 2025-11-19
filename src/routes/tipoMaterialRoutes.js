// src/routes/tipoMaterialRoutes.js

const express = require('express');
const {
  getAllTiposMaterial,
  getTipoMaterialById,
  createTipoMaterial,
  updateTipoMaterial,
  deleteTipoMaterial
} = require('../controllers/tipoMaterialController');

const router = express.Router();

router.get('/', getAllTiposMaterial);
router.get('/:id_tipo_de_material', getTipoMaterialById);
router.post('/', createTipoMaterial);
router.put('/:id_tipo_de_material', updateTipoMaterial);
router.delete('/:id_tipo_de_material', deleteTipoMaterial);

module.exports = router;
