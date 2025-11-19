const express = require('express');
const cors = require('cors');

const authRoutes = require('./routes/authRoutes');
const tipoMaterialRoutes = require('./routes/tipoMaterialRoutes');
const materialRoutes = require('./routes/materialesRoutes');
const menuRoutes = require('./routes/menuRoutes');
const clientesRoutes = require('./routes/clientesRoutes'); 
const proveedoresRoutes = require('./routes/proveedoresRoutes'); 
const entradaSalidaMaterialesRoutes = require('./routes/entradaMaterialRoutes');
const departamentosRoutes = require('./routes/departamentosRoutes'); 
const municipiosRoutes = require('./routes/municipiosRoutes'); 
const despachoRoutes = require('./routes/despachoRoutes'); 
const selectionsRoutes = require('./routes/selectionsRoutes'); 
const asignacionRoutes = require('./routes/asignacionRoutes'); 
const caratulasRoutes = require('./routes/caratulasRoutes');
const indicadoresRoutes = require('./routes/indicadoresRoutes'); 
const vehiculoChoferRoutes = require('./routes/chofer_vehiculo_Routes'); 
const pdfEntradaRoutes = require('./routes/PDF_Routes/pdfRoutes');

const pool = require('../db/db'); 
const app = express();

app.use(cors());
app.use(express.json());

app.set('view engine', 'ejs');
app.set('views', '../PDF'); 

app.use('/api/auth', authRoutes);
app.use('/api/material', materialRoutes);
app.use('/api/tipos_material', tipoMaterialRoutes);
app.use('/api/menus', menuRoutes);
app.use('/api/usuarios', clientesRoutes); 
app.use('/api/proveedores', proveedoresRoutes); 
app.use('/api/materiales', entradaSalidaMaterialesRoutes);
app.use('/api/departamentos', departamentosRoutes); 
app.use('/api/municipios', municipiosRoutes); 
app.use('/api/despachos', despachoRoutes); 
app.use('/api/selections', selectionsRoutes);
app.use('/api/asignaciones', asignacionRoutes); 
app.use('/api/caratulas', caratulasRoutes);
app.use('/api/indicadores', indicadoresRoutes); 
app.use('/api/vehiculo', vehiculoChoferRoutes); 
app.use('/api/pdf', pdfEntradaRoutes); 

const testConnection = async () => {
  try {
    await pool.query('SELECT NOW()');
    console.log('Conexión a la base de datos establecida');
  } catch (error) {
    console.error('Error en la conexión a la base de datos:', error);
  }
};

testConnection();

module.exports = app;
