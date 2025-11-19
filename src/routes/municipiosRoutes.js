// municipiosRoutes.js
const express = require('express');
const router = express.Router();
const { createMunicipio, getAllMunicipios, updateMunicipio, deleteMunicipio, getMunicipiosByDepartamento } = require('../controllers/municipiosController');

// Rutas de municipios
router.post('/', createMunicipio);
router.get('/', getAllMunicipios);

// Cambiar la ruta de 'getMunicipiosByDepartamento' para aceptar el ID del departamento en la URL
router.get('/depas/:id', getMunicipiosByDepartamento);  // Aquí :id es el parámetro dinámico que representa el ID del departamento

router.put('/:id', updateMunicipio);
router.delete('/:id', deleteMunicipio);

module.exports = router;
