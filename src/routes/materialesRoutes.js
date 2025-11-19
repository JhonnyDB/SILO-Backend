const express = require('express');
const {
    getAllMaterials,
    getMaterialById,
    createMaterial,
    updateMaterial,
    deleteMaterial,
    getMunicipioIdByName,
    getStockByMaterial,
    getStockByState,
    getMaterialByTiposDeMaterial,
    alertMaterial,
    getHistorialEntradaSalida,
    getMovimientosPorMaterial,
    getAllMaterials_ByUsuario
} = require('../controllers/materialesController');

const router = express.Router();

router.get('/historial', getHistorialEntradaSalida);
router.get('/historial_kardex', getMovimientosPorMaterial);

router.get('/alertas/a', alertMaterial);             

router.get('/', getAllMaterials);                   
router.get('/:id_material/stock', getStockByMaterial);
router.get('/:id_material/estado', getStockByState);
router.post('/tipos', getMaterialByTiposDeMaterial);
router.post('/municipio/', getMunicipioIdByName);
router.get('/:id_material', getMaterialById);        
router.post('/', createMaterial);
router.put('/:id_material', updateMaterial);
router.delete('/:id_material', deleteMaterial);
router.get('/departamentos/:id_usuario', getAllMaterials_ByUsuario);


module.exports = router;
