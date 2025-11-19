const express = require('express');

const { 
    getAsignaciones, 
    createAsignaciones, 
    uploadRespaldo, 
    uploadMiddleware, 
    downloadRespaldo, 
    borrarArchivo,
    devolverAsignaciones, 
    reasignarMateriales,    
    getAsignacionesPorUsuario
} = require('../controllers/asignacionController');

const router = express.Router();

router.get('/', getAsignaciones);
router.get('/:id_usuario', getAsignacionesPorUsuario);
router.post('/upload_respaldo', uploadMiddleware, uploadRespaldo);
router.get('/download/:id_usuario', downloadRespaldo);
router.delete('/delete/:id_usuario', borrarArchivo);
router.post('/', createAsignaciones);
router.post('/devolver', devolverAsignaciones);
router.put('/reasignar', reasignarMateriales);

module.exports = router;
