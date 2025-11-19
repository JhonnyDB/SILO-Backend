const express = require('express');
const router = express.Router();

const {
    getAllEntries,
    createEntry,
    getAllOutputs,
    createOutput,
    listarSalidasPorUsuario,
    confirmarSalidasDeMaterial,
    Reingreso_Materiales
} = require('../controllers/entradaMaterialController');

router.get('/entradas', getAllEntries);
router.post('/entradas', createEntry);
router.get('/salidas', getAllOutputs);
router.post('/salidas', createOutput);
router.post('/salidas/usuario', listarSalidasPorUsuario);
router.post('/confirmar_salidas', confirmarSalidasDeMaterial);
router.post('/reingreso', Reingreso_Materiales);

module.exports = router;
