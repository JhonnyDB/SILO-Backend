const express = require('express');

const {
    Indicador_1,
    Indicador_2,
    Indicador_3,
    Indicador_4,
    Indicador_5,
    Indicador_6,
    Indicador_7,
    Indicador_8,
    Indicador_9,
    Indicador_10,
    Indicador_11,
    Indicador_12,
    Indicador_13,
    Indicador_14,
    Indicador_15,
    Indicador_16,
    Indicador_17,
    Indicador_18,
    Indicador_19,
    Indicador_20,
    Indicador_21,
    Indicador_22,
    Indicador_23,
    Indicador_24,
    Indicador_25,
    Indicador_26,
    Indicador_27,
    Indicador_28,
    Indicador_29,
    Indicador_30,
    Indicador_31,
    Indicador_32,
    Indicador_33,
    obtenerUsuarioPorAG,
    obtenerUsuarioPorAE,
    obtenerUsuarioPorCO,
    obtenerUsuarioPorJAG,
    obtenerUsuarioPorLogNac,
    obtenerUsuarioPorLogDep,
    obtenerUsuarioPorUtca,
    obtenerGeomPorAE,
    obtenerGeom,
    retornoMaterialIndicador,
    historialPorUsuario
} = require('../controllers/indicadoresController');

const router = express.Router();

router.get('/1', Indicador_1); 
router.get('/2', Indicador_2); 
router.get('/3', Indicador_3); 
router.get('/4', Indicador_4); 
router.get('/5', Indicador_5); 
router.get('/6', Indicador_6); 
router.get('/7', Indicador_7); 
router.get('/8', Indicador_8); 
router.get('/9', Indicador_9); 
router.get('/10', Indicador_10); 
router.get('/11', Indicador_11); 
router.get('/12', Indicador_12); 
router.get('/13', Indicador_13); 
router.get('/14', Indicador_14); 
router.get('/15', Indicador_15); 
router.get('/16', Indicador_16); 
router.get('/17', Indicador_17); 
router.get('/18', Indicador_18); 
router.get('/19', Indicador_19); 
router.get('/20', Indicador_20); 
router.get('/21', Indicador_21); 
router.get('/22', Indicador_22); 
router.get('/23', Indicador_23); 
router.get('/24', Indicador_24); 
router.get('/25', Indicador_25); 
router.get('/26', Indicador_26); 
router.get('/27', Indicador_27); 
router.get('/28', Indicador_28); 
router.get('/29', Indicador_29); 
router.get('/30', Indicador_30); 
router.get('/31', Indicador_31); 
router.get('/32', Indicador_32); 
router.get('/33', Indicador_33); 
router.get('/usuario_ag/:codigo_ag', obtenerUsuarioPorAG);
router.get('/usuario_ae/:codigo_ae', obtenerUsuarioPorAE);
router.get('/usuario_co/:codigo_co', obtenerUsuarioPorCO);
router.get('/usuario_jag/:codigo_jag', obtenerUsuarioPorJAG);
router.get('/usuario_log_nac/:codigo_ag', obtenerUsuarioPorLogNac);
router.get('/usuario_log_dep/:codigo_ag', obtenerUsuarioPorLogDep);
router.get('/usuario_utca/:codigo_ag', obtenerUsuarioPorUtca);
router.get("/geom/:ae_unico?", obtenerGeomPorAE);
router.get("/geomDepa", obtenerGeom);
router.get("/retornoMaterial", retornoMaterialIndicador);
router.get("/historialusuario/:id_usuario", historialPorUsuario);

module.exports = router;