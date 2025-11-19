// src/routes/departamentosRoutes.js
const express = require('express');
const router = express.Router();

const { createDepartamento, getAllDepartamentos, getDepartamentoById, updateDepartamento, deleteDepartamento } = require('../controllers/despartamentosController');

router.get('/', getAllDepartamentos);
router.get('/:id', getDepartamentoById);
router.post('/', createDepartamento);
router.put('/:id', updateDepartamento);
router.delete('/:id', deleteDepartamento);

module.exports = router;
