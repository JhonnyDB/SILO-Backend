const express = require('express');

const {
    obtenerCaratulas,
    historial_ags,
    historial_aes,
    historial_co,
    historial_ex,
    registrarCaratulasAG,
    validarCaratula,
    registrarCaratulasAE,
    registrarCaratulasAgAe,
    listarMaterialesPorCodigo,
    listarMaterialesAgAeSeparados,
    getCodigosConMateriales,
    listarObservacionesConMateriales,
    listarObservacionesCaratulas,
    historial_jag,
    obtenerDestinoCaratula,
    obtenerCodigosPorUsuario,
    solventarObservacion
} = require('../controllers/caratulasController');

const router = express.Router();

router.get('/', obtenerCaratulas); 
router.get('/historial_ag', historial_ags); 
router.get('/historial_ae', historial_aes);
router.get('/historial_co', historial_co);
router.get('/historial_ex', historial_ex);
router.get('/historial_jag', historial_jag);
router.get('/validar/:codigo', validarCaratula);
router.get('/destino', obtenerDestinoCaratula); 
router.get('/materiales', listarMaterialesAgAeSeparados);
router.get('/codigos', getCodigosConMateriales );
router.get('/observaciones', listarObservacionesConMateriales );

router.post('/destino_usuario', obtenerCodigosPorUsuario); 
router.post('/ag', registrarCaratulasAG); 
router.post('/ae', registrarCaratulasAE); 
router.post('/ag_ae', registrarCaratulasAgAe);
router.post('/listar_materiales', listarMaterialesPorCodigo);
router.post('/observaciones_caratulas', listarObservacionesCaratulas);
router.post('/solventar', solventarObservacion);

module.exports = router;
