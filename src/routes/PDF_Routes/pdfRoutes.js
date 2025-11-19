const express = require('express');
const { 
        getPDFEntrada,
        getPDFSalida,
        getPDFReingreso,
        getPDFDespacho,
        getPDFCaratulasAuto,
        getPDFAsignacion,
        getPDFActa,
        getListadodeMateriales,
        getListadodeMaterialesExcel,
        limpiezaMaterial
} = require('../../controllers/PDF_Controller/pdfController');

const router = express.Router();

router.get('/formularioe/:codigo', getPDFEntrada);
router.get('/formularios/:codigo', getPDFSalida);
router.get('/formularior/:codigo', getPDFReingreso);

router.get('/formulariod/:codigo', getPDFDespacho);
router.get('/caratulas', getPDFCaratulasAuto);

router.get('/asignacion/:id_usuario', getPDFAsignacion);
router.get('/acta', getPDFActa);

router.get('/listadoMaterial', getListadodeMateriales);
router.get('/listadoMaterialExcel', getListadodeMaterialesExcel);
router.get('/limpiezaMaterial', limpiezaMaterial);

module.exports = router;
