const express = require('express');
const multer = require('multer');
const upload = multer({ dest: 'uploads/' }); // carpeta donde se guardan temporalmente los excels
const xlsx = require('xlsx'); // ✅ para leer Excel

const { 
  createItem, 
  validarSecuenciaCaratulas,
  listarCodigosPorDepartamentoMunicipio,
  getItemsConMateriales,
  getResumenPorDepartamento,
  cargarBolsaDesdeExcel,
  cargaCODesdeExcel,
  cargarJAGDesdeExcel,
  cargarCajaDesdeExcel,
  getDetalleContenedor,

  cargarMarcoMultipleExcelCaja,
  cargarMarcoMultipleExcelBolsa,
  cargarMarcoMultipleExcelCentroOperativo,
  cargarMarcoMultipleExcelJefeAG,

  getDetalleMarcoMultiple, 
  cambiarEstadoItems,
  actualizarRetornoDetalle,
  actualizarObservacionItem
} = require('../controllers/despachoController');

const router = express.Router();

router.post('/caratulas_validacion', validarSecuenciaCaratulas);
router.post('/', createItem); 
router.post('/codigos', listarCodigosPorDepartamentoMunicipio); 
router.get('/items', getItemsConMateriales); 
router.get('/items_dep', getResumenPorDepartamento); 

router.post('/cargar_excel_bolsas', upload.single('file'), cargarBolsaDesdeExcel);
router.post('/cargar_excel_co', upload.single('file'), cargaCODesdeExcel);
router.post('/cargar_excel_jag', upload.single('file'), cargarJAGDesdeExcel);
router.post('/cargar_excel_caja', upload.single('file'), cargarCajaDesdeExcel);

router.post('/cargar_excel_marcos_caja', upload.single('file'), cargarMarcoMultipleExcelCaja);
router.post('/cargar_excel_marcos_bolsa', upload.single('file'), cargarMarcoMultipleExcelBolsa);
router.post('/cargar_excel_marcos_centro', upload.single('file'), cargarMarcoMultipleExcelCentroOperativo);
router.post('/cargar_excel_marcos_jefeag', upload.single('file'), cargarMarcoMultipleExcelJefeAG);

router.get('/detalle/:id_contenedor', getDetalleContenedor);

router.get('/detalle_marco/:tipo', getDetalleMarcoMultiple);
router.post('/cambiar_estado_items', cambiarEstadoItems);

router.post('/actualizar_retorno', actualizarRetornoDetalle);
router.post('/actualizar_observacion', actualizarObservacionItem);

module.exports = router;
