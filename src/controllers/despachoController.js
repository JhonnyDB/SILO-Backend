const { v3: uuidv3 } = require('uuid');
const QRCode = require('qrcode');
const path = require('path');
const fs = require('fs');
const pool = require('../../db/db'); 
const xlsx = require('xlsx');

const qrDirectory = path.join(__dirname, '..', '..', 'qr_codes');

if (!fs.existsSync(qrDirectory)) {
  fs.mkdirSync(qrDirectory, { recursive: true });
}

const createItem = async (req, res) => {
  const { items, fecha_envio, id_usuario } = req.body;
  if (!Array.isArray(items) || !fecha_envio || !id_usuario) {
    return res.status(400).json({ message: 'Faltan campos requeridos: items, fecha_envio o id_usuario.' });
  }
  const resultados = [];
  try {
    for (const registro of items) {
      const {
        id_contenedor,
        id_departamento,
        id_municipio,
        materiales,
        codigo_unico
      } = registro;
      if (!id_contenedor || !id_departamento || !Array.isArray(materiales)) {
        return res.status(400).json({ message: 'Faltan campos requeridos en uno de los registros.' });
      }
      const { rows: [contenedor] } = await pool.query(
        'SELECT nombre_contenedor FROM logistica.tabla_contenedor WHERE id_contenedor = $1',
        [id_contenedor]
      );
      if (!contenedor) {
        return res.status(404).json({ message: `No se encontró el contenedor con ID ${id_contenedor}` });
      }
      const nombreContenedor = contenedor.nombre_contenedor.toLowerCase();
      const requiereMunicipio = ['bolsa', 'yute', 'sobre', 'centro_operativo', 'caja_extra', 'caja_jefe_ag'].includes(nombreContenedor);
      if (requiereMunicipio && !id_municipio) {
        return res.status(400).json({ message: `${nombreContenedor.toUpperCase()} requiere id_municipio.` });
      }
      const requiereCodigo = ['caja', 'bolsa', 'caja_extra', 'caja_jefe_ag', 'centro_operativo'].includes(nombreContenedor);
      if (requiereCodigo && !codigo_unico) {
        return res.status(400).json({
          message: `${nombreContenedor.toUpperCase()} requiere un código único asignado manualmente.`
        });
      }
      const { rows: [countRow] }  = await pool.query(
        `SELECT COUNT(*) FROM logistica.tabla_item_contenedor t
          JOIN logistica.tabla_contenedor c ON t.id_contenedor = c.id_contenedor
          WHERE LOWER(c.nombre_contenedor) = $1`,
        [nombreContenedor]
      );
      const secuencia = String(parseInt(countRow.count) + 1).padStart(3, '0');
      const nombre_item = `${nombreContenedor}_${secuencia}`;
      const codigoFinal = requiereCodigo ? codigo_unico : null;
      const idMunicipioFinal = requiereMunicipio ? id_municipio : null;
      const { rows: [item] } = await pool.query(`
        INSERT INTO logistica.tabla_item_contenedor (
          id_contenedor, codigo_unico, nombre_item, estado,
          fecha_envio, hora_envio, id_departamento, id_municipio, id_usuario
        ) VALUES ($1, $2, $3, 'ENVIO', $4, CURRENT_TIMESTAMP, $5, $6, $7)
        RETURNING id_item
      `, [
        id_contenedor, codigoFinal, nombre_item,
        fecha_envio, id_departamento, idMunicipioFinal, id_usuario
      ]);
      const id_item = item.id_item;
      for (const mat of materiales) {
        const {
          id_material,
          id_tipo_de_material,
          cantidad,
          estado = 'BUENO',
          ag = '',
          ae = ''
        } = mat;
        let agFinal = '';
        let aeFinal = '';
        if (nombreContenedor === 'caja' || nombreContenedor === 'caja_extra' || nombreContenedor === 'caja_jefe_ag') {
          agFinal = ag || '';
        } else if (nombreContenedor === 'bolsa') {
          aeFinal = ae || '';
        }
        await pool.query(`
          INSERT INTO logistica.tabla_despacho_detalle (
            id_item, id_material, id_tipo_de_material,
            cantidad_de_materiales_enviados_total, estado_de_los_materiales,
            form_log, ag, ae  
          ) VALUES ($1,$2,$3,$4,$5,'FORM_LOG_03',$6,$7)
        `, [
          id_item, id_material, id_tipo_de_material,
          cantidad, estado, agFinal, aeFinal
        ]);
      }
      resultados.push({ id_item, nombre_item, codigo_unico });
    }
    res.status(201).json({
      message: 'Ítems y materiales registrados correctamente.',
      resultados
    });
  } catch (error) {
    console.error('Error en createItem:', error);
    res.status(500).json({ message: 'Error interno del servidor', error: error.message });
  }
};

const validarSecuenciaCaratulas = async (req, res) => {
  const { ags = [], aes = [] } = req.body;
  if (!Array.isArray(ags) || !Array.isArray(aes)) {
    return res.status(400).json({ error: "ags y aes deben ser arreglos" });
  }
  const codigos = [
    ...ags.map(c => ({ tipo: 'AG', codigo: c })),
    ...aes.map(c => ({ tipo: 'AE', codigo: c }))
  ];
  const resultados = [];
  for (const item of codigos) {
    const columna = item.tipo === 'AG' ? 'codigo_unico_ag' : 'codigo_unico_ae';
    const codigo = item.codigo;
    try {
      const query = `
        SELECT 
          r.estado_caratula, Q
          r.fecha_hora_envio, 
          r.fecha_hora_recepcion, 
          u.id_usuario,
          u.nombres,
          u.ap_paterno,
          u.ap_materno
        FROM logistica.recepcion_envio_caratulas r
        JOIN logistica.tabla_usuarios u ON r.id_usuario = u.id_usuario
        WHERE r.${columna} = $1
        ORDER BY 
          CASE 
            WHEN r.estado_caratula = 'ENVIO' THEN r.fecha_hora_envio 
            ELSE r.fecha_hora_recepcion 
          END DESC
        LIMIT 1
      `;
      const { rows } = await pool.query(query, [codigo]);
      if (rows.length === 0) {
        resultados.push({
          tipo: item.tipo,
          codigo,
          historial: false,
          siguiente_accion: "ENVIO",
          mensaje: "Disponible para primer ENVÍO"
        });
      } else {
        const ultima = rows[0];
        const estado = ultima.estado_caratula;
        const fecha = new Date(estado === 'ENVIO' ? ultima.fecha_hora_envio : ultima.fecha_hora_recepcion);
        const siguiente = estado === 'ENVIO' ? 'RECEPCION' : 'ENVIO';
        resultados.push({
          tipo: item.tipo,
          codigo,
          historial: true,
          ultimo_estado: estado,
          fecha_ultimo_estado_fecha: fecha.toISOString().split('T')[0], 
          fecha_ultimo_estado_hora: fecha.toTimeString().split(' ')[0], 
          usuario_ultimo: {
            id: ultima.id_usuario,
            nombre_completo: `${ultima.nombres} ${ultima.ap_paterno} ${ultima.ap_materno}`
          },
          siguiente_accion: siguiente,
          mensaje: `Última acción fue ${estado}, siguiente debe ser ${siguiente}`
        });
      }
    } catch (err) {
      console.error("Error al consultar código:", item.codigo, err);
      resultados.push({
        tipo: item.tipo,
        codigo: item.codigo,
        error: "Error al consultar este código"
      });
    }
  }
  res.json({ resultados });
};

const listarCodigosPorDepartamentoMunicipio = async (req, res) => {
  try {
    const { id_departamento, id_municipio } = req.body;
    if (!id_departamento || !id_municipio) {
      return res.status(400).json({ error: 'Debe enviar id_departamento y id_municipio' });
    }
    const depResult = await pool.query(
      `SELECT 1 FROM logistica.tabla_departamento WHERE id_departamento = $1`,
      [id_departamento]
    );
    if (depResult.rowCount === 0) {
      return res.status(404).json({ error: 'Departamento no encontrado' });
    }
    const munResult = await pool.query(
      `SELECT 1 FROM logistica.tabla_municipio WHERE id_municipio = $1 AND id_departamento = $2`,
      [id_municipio, id_departamento]
    );
    if (munResult.rowCount === 0) {
      return res.status(404).json({ error: 'Municipio no encontrado o no pertenece al departamento' });
    }
    const queryEsperados = `
      SELECT DISTINCT
        vcam.ag_unico,
        vcam.ae_unico
      FROM marco_area.vw_ca_aes_6mpios vcam
      JOIN logistica.tabla_departamento td 
        ON LOWER(TRIM(td.nombre_departamento)) = LOWER(TRIM(vcam.depto))
      JOIN logistica.tabla_municipio tm 
        ON LOWER(TRIM(tm.nombre_municipio)) = LOWER(TRIM(vcam.mpio)) AND tm.id_departamento = td.id_departamento
      WHERE td.id_departamento = $1 
        AND tm.id_municipio = $2
    `;
    const queryRegistrados = `
      SELECT DISTINCT codigo_unico
      FROM logistica.tabla_item_contenedor
      WHERE id_departamento = $1
        AND id_municipio = $2
        AND codigo_unico IS NOT NULL
    `;
    const [esperadosResult, registradosResult] = await Promise.all([
      pool.query(queryEsperados, [id_departamento, id_municipio]),
      pool.query(queryRegistrados, [id_departamento, id_municipio])
    ]);
    const registradosSet = new Set(
      registradosResult.rows.map(r => r.codigo_unico?.trim())
    );
    const codigosAgNoRegistrados = new Set();
    const codigosAeNoRegistrados = new Set();
    const codigosAgRegistrados = new Set();
    const codigosAeRegistrados = new Set();
    for (const row of esperadosResult.rows) {
      const ag = row.ag_unico?.trim();
      const ae = row.ae_unico?.trim();
      if (ag) {
        const agRegistrado = [...registradosSet].some(c => c.startsWith(ag));
        if (agRegistrado) codigosAgRegistrados.add(ag);
        else codigosAgNoRegistrados.add(ag);
      }
      if (ae) {
        const aeRegistrado = registradosSet.has(ae);
        if (aeRegistrado) codigosAeRegistrados.add(ae);
        else codigosAeNoRegistrados.add(ae);
      }
    }
    return res.json({
      departamento: id_departamento,
      municipio: id_municipio,
      codigos_ag: Array.from(codigosAgNoRegistrados),
      codigos_ae: Array.from(codigosAeNoRegistrados),
      codigos_ag_registrados: Array.from(codigosAgRegistrados),
      codigos_ae_registrados: Array.from(codigosAeRegistrados)
    });
  } catch (error) {
    console.error('Error en listarCodigosPorDepartamentoMunicipio:', error);
    return res.status(500).json({ error: 'Error interno del servidor' });
  }
};

const getItemsConMateriales = async (req, res) => {
  try {
    const { rows } = await pool.query(`
      SELECT
        ic.id_item,
        ic.nombre_item,
        ic.codigo_unico,
        ic.estado,
        ic.observacion,
        c.nombre_contenedor,       
        dpto.nombre_departamento,
        muni.nombre_municipio,
        json_agg(
          json_build_object(
            'id_despacho_detalle', dd.id_despacho_detalle,
            'id_material', m.id_material,
            'material', m.nombre_de_material,
            'tipo', tm.tipo_de_material,
            'cantidad', dd.cantidad_de_materiales_enviados_total,
            'estado', dd.estado_de_los_materiales,
            'retorno', dd.retorno,
            'vacios', dd.vacios,
            'llenos', dd.llenos,
            'total', dd.total,
            'faltantes', dd.faltantes
          )
        ) FILTER (WHERE dd.id_despacho_detalle IS NOT NULL) AS materiales,
        json_agg(
          json_build_object(
            'id_observacion', o.id_observacion,
            'tipo', o.tipo_observacion,
            'descripcion', o.descripcion_observacion,
            'estado', o.estado_observacion,
            'fecha', o.fecha_observacion,
            'cargo_observador', o.cargo_observador,
            'cargo_superior', o.cargo_superior,
            'materiales_observados',
              CASE
                WHEN o.materiales_lista IS NULL OR o.materiales_lista = '' THEN '[]'::json
                WHEN strpos(o.materiales_lista, ',') = 0 THEN
                  json_build_array(
                    json_build_object(
                      'material', TRIM(split_part(o.materiales_lista, ':', 1)),
                      'cantidad', TRIM(split_part(o.materiales_lista, ':', 2))
                    )
                  )
                ELSE (
                  SELECT json_agg(
                    json_build_object(
                      'material', TRIM(split_part(m, ':', 1)),
                      'cantidad', TRIM(split_part(m, ':', 2))
                    )
                  )
                  FROM unnest(string_to_array(o.materiales_lista, ',')) AS m
                )
              END,
            'usuario_observador', json_build_object(
              'id_usuario', u.id_usuario,
              'nombres', u.nombres,
              'ap_paterno', u.ap_paterno,
              'ap_materno', u.ap_materno,
              'cargo_silo', u.cargo_silo,
              'celular', u.celular,
              'ci', u.ci,
              'correo_personal', u.correo_personal,
              'correo_institucional', u.correo_institucional
            )
          )
        ) FILTER (WHERE o.id_observacion IS NOT NULL) AS observaciones
      FROM logistica.tabla_item_contenedor ic
      JOIN logistica.tabla_contenedor c ON ic.id_contenedor = c.id_contenedor
      JOIN logistica.tabla_departamento dpto ON ic.id_departamento = dpto.id_departamento
      LEFT JOIN logistica.tabla_municipio muni ON ic.id_municipio = muni.id_municipio
      LEFT JOIN logistica.tabla_despacho_detalle dd ON ic.id_item = dd.id_item
      LEFT JOIN logistica.tabla_material m ON dd.id_material = m.id_material
      LEFT JOIN logistica.tabla_tipo_material tm ON m.id_tipo_de_material = tm.id_tipo_de_material
      LEFT JOIN logistica.tabla_observaciones o ON o.titulo_observacion = ic.codigo_unico
      LEFT JOIN logistica.tabla_usuarios u ON u.id_usuario = o.id_usuario_observador
      GROUP BY ic.id_item, ic.nombre_item, ic.codigo_unico, ic.estado, c.nombre_contenedor,
        dpto.nombre_departamento, muni.nombre_municipio
      ORDER BY ic.id_item DESC
    `);
    const cajas = [];
    const bolsas = [];
    const cajasExtra = [];
    const cajasCO = [];
    const cajasJAG = [];
    for (const item of rows) {
      const materialesMap = new Map();
      (item.materiales || []).forEach(mat => {
        const key = mat.id_material + '-' + mat.cantidad + '-' + mat.estado;
        if (!materialesMap.has(key)) materialesMap.set(key, mat);
      });
      item.materiales = Array.from(materialesMap.values());
      let observacionesFiltradas = (item.observaciones || []).filter(o => o !== null);
      const obsSet = new Set();
      observacionesFiltradas = observacionesFiltradas.filter(obs => {
        const key = obs.id_observacion + JSON.stringify(obs.materiales_observados);
        if (obsSet.has(key)) return false;
        obsSet.add(key);
        return true;
      });
      item.materiales = item.materiales.map(mat => {
        const obsParaMat = observacionesFiltradas.find(obs =>
          obs.materiales_observados.some(mObs => mObs.material.trim() === mat.material.trim())
        );
        return {
          ...mat,
          observacion: obsParaMat
            ? {
                id_observacion: obsParaMat.id_observacion,
                descripcion: obsParaMat.descripcion,
                estado: obsParaMat.estado,
                fecha: obsParaMat.fecha,
                cargo_observador: obsParaMat.cargo_observador,
                cargo_superior: obsParaMat.cargo_superior,
                cantidad_observada: obsParaMat.materiales_observados.find(mObs => mObs.material.trim() === mat.material.trim())?.cantidad,
                usuario_observador: obsParaMat.usuario_observador
              }
            : mat.observacion || null
        };
      });
      delete item.observaciones;
      switch (item.nombre_contenedor) {
        case 'CAJA':
          cajas.push({ ...item, bolsas: [], caja_extra: null, caja_co: null, caja_jag: null });
          break;
        case 'BOLSA':
          bolsas.push(item);
          break;
        case 'CAJA_EXTRA':
          cajasExtra.push(item);
          break;
        case 'CENTRO_OPERATIVO':
          cajasCO.push(item);
          break;
        case 'CAJA_JEFE_AG':
          cajasJAG.push(item);
          break;
      }
    }
    for (const caja of cajas) {
      const codigoBase = caja.codigo_unico;
      caja.bolsas = bolsas.filter(b => b.codigo_unico.startsWith(codigoBase));
      caja.caja_extra = cajasExtra.find(c => c.codigo_unico === `${codigoBase}_EX`) || null;
      caja.caja_co = cajasCO.find(c => c.codigo_unico === `${codigoBase}_CO`) || null;
      caja.caja_jag = cajasJAG.find(c => c.codigo_unico === `${codigoBase}_JAG`) || null;
    }
    res.status(200).json({
      message: 'Cajas con sus bolsas, materiales y observaciones correctamente cargados.',
      data: cajas
    });
  } catch (error) {
    console.error('Error al obtener los ítems:', error);
    res.status(500).json({ message: 'Error interno del servidor', error: error.message });
  }
};

const getResumenPorDepartamento = async (req, res) => {
  try {
    const { id_departamento } = req.query;
    const values = [];
    let query = `
      SELECT
        dpto.id_departamento,
        dpto.nombre_departamento,
        COUNT(CASE WHEN c.nombre_contenedor = 'CAJA' THEN 1 END) AS cajas,
        COUNT(CASE WHEN c.nombre_contenedor = 'BOLSA' THEN 1 END) AS bolsas,
        COUNT(CASE WHEN c.nombre_contenedor = 'CAJA_EXTRA' THEN 1 END) AS cajas_extra,
        COUNT(CASE WHEN c.nombre_contenedor = 'CENTRO_OPERATIVO' THEN 1 END) AS cajas_co,
        COUNT(CASE WHEN c.nombre_contenedor = 'CAJA_JEFE_AG' THEN 1 END) AS cajas_jag
      FROM logistica.tabla_item_contenedor ic
      JOIN logistica.tabla_contenedor c ON ic.id_contenedor = c.id_contenedor
      JOIN logistica.tabla_departamento dpto ON ic.id_departamento = dpto.id_departamento
    `;
    if (id_departamento && id_departamento != 0) {
      query += ` WHERE dpto.id_departamento = $1 `;
      values.push(id_departamento);
    }
    query += ` GROUP BY dpto.id_departamento, dpto.nombre_departamento ORDER BY dpto.nombre_departamento `;
    const { rows } = await pool.query(query, values);
    let totalesGenerales = null;
    if (!id_departamento || id_departamento == 0) {
      totalesGenerales = {
        cajas: 0,
        bolsas: 0,
        cajas_extra: 0,
        cajas_co: 0,
        cajas_jag: 0
      };
      rows.forEach(dep => {
        totalesGenerales.cajas += Number(dep.cajas);
        totalesGenerales.bolsas += Number(dep.bolsas);
        totalesGenerales.cajas_extra += Number(dep.cajas_extra);
        totalesGenerales.cajas_co += Number(dep.cajas_co);
        totalesGenerales.cajas_jag += Number(dep.cajas_jag);
      });
    }
    res.status(200).json({
      message: 'Totales calculados correctamente',
      departamentos: rows,
      totales: totalesGenerales
    });

  } catch (error) {
    console.error('Error al generar totales:', error);
    res.status(500).json({ message: 'Error interno del servidor', error: error.message });
  }
};


const cargarBolsaDesdeExcel = async (req, res) => {
  try {
    const file = req.file;
    const workbook = xlsx.readFile(file.path);
    const sheet = workbook.Sheets[workbook.SheetNames[0]];
    const rows = xlsx.utils.sheet_to_json(sheet);
    const cajasMap = new Map(); 
    const items = [];
    for (const row of rows) {
      const { nombre_departamento, nombre_municipio, codigo_unico, ...materialCols } = row;
      const { rows: [dep] } = await pool.query(
        "SELECT id_departamento FROM logistica.tabla_departamento WHERE LOWER(nombre_departamento)=LOWER($1)",
        [nombre_departamento]
      );
      const { rows: [mun] } = await pool.query(
        "SELECT id_municipio FROM logistica.tabla_municipio WHERE LOWER(nombre_municipio)=LOWER($1)",
        [nombre_municipio]
      );
      if (!cajasMap.has(codigo_unico)) {
        cajasMap.set(codigo_unico, 1);
      } else {
        cajasMap.set(codigo_unico, cajasMap.get(codigo_unico) + 1);
      }
      const materialesBolsa = [];
      for (const [col, val] of Object.entries(materialCols)) {
        let cantidad = Number(val);
        if (!cantidad || cantidad === 0) continue;
        cantidad = cantidad % 1 >= 0.51 ? Math.ceil(cantidad) : Math.floor(cantidad);
        const { rows: [mat] } = await pool.query(
          "SELECT id_material, id_tipo_de_material FROM logistica.tabla_material WHERE LOWER(nombre_de_material)=LOWER($1)",
          [col.toLowerCase()]
        );
        if (mat) {
          materialesBolsa.push({
            id_material: mat.id_material,
            id_tipo_de_material: mat.id_tipo_de_material,
            cantidad,
            estado: "BUENO",
            ag: '', 
            ae: `AE${String(codigo_unico).padStart(3,'0')}`, 
            form_log: 'FORM_EXCEL'
          });
        }
      }
      if (materialesBolsa.length) {
        items.push({
          id_contenedor: 2, 
          id_departamento: dep?.id_departamento,
          id_municipio: mun?.id_municipio,
          codigo_unico: codigo_unico,
          materiales: materialesBolsa
        });
      }
    }
    for (const [codigo, cantidad] of cajasMap.entries()) {
      const { rows: [matBolsaCensal] } = await pool.query(
        "SELECT id_material, id_tipo_de_material FROM logistica.tabla_material WHERE LOWER(nombre_de_material)='bolsa censal'"
      );
      if (matBolsaCensal) {
        items.push({
          id_contenedor: 2, 
          id_departamento: null,
          id_municipio: null,
          codigo_unico: codigo, 
          materiales: [{
            id_material: matBolsaCensal.id_material,
            id_tipo_de_material: matBolsaCensal.id_tipo_de_material,
            cantidad, 
            estado: "BUENO",
            ag: `AE${String(codigo).padStart(3,'0')}`,
            ae: '',
            form_log: 'FORM_EXCEL'
          }]
        });
      }
    }
    req.body = { items, fecha_envio: new Date(), id_usuario: 3 };
    return createItem(req, res);
  } catch (err) {
    console.error(err);
    res.status(500).json({ message: "Error procesando Excel", error: err.message });
  }
};

const cargaCODesdeExcel = async (req, res) => {
  try {
    const file = req.file;
    const workbook = xlsx.readFile(file.path);
    const sheet = workbook.Sheets[workbook.SheetNames[0]];
    const rows = xlsx.utils.sheet_to_json(sheet);
    const cajasMap = new Map(); 
    const items = [];
    for (const row of rows) {
      const { nombre_departamento, nombre_municipio, codigo_unico, ...materialCols } = row;
      const { rows: [dep] } = await pool.query(
        "SELECT id_departamento FROM logistica.tabla_departamento WHERE LOWER(nombre_departamento)=LOWER($1)",
        [nombre_departamento]
      );
      const { rows: [mun] } = await pool.query(
        "SELECT id_municipio FROM logistica.tabla_municipio WHERE LOWER(nombre_municipio)=LOWER($1)",
        [nombre_municipio]
      );
      if (!cajasMap.has(codigo_unico)) {
        cajasMap.set(codigo_unico, 1);
      } else {
        cajasMap.set(codigo_unico, cajasMap.get(codigo_unico) + 1);
      }
      const materialesBolsa = [];
      for (const [col, val] of Object.entries(materialCols)) {
        let cantidad = Number(val);
        if (!cantidad || cantidad === 0) continue;
        cantidad = cantidad % 1 >= 0.51 ? Math.ceil(cantidad) : Math.floor(cantidad);
        const { rows: [mat] } = await pool.query(
          "SELECT id_material, id_tipo_de_material FROM logistica.tabla_material WHERE LOWER(nombre_de_material)=LOWER($1)",
          [col.toLowerCase()]
        );
        if (mat) {
          materialesBolsa.push({
            id_material: mat.id_material,
            id_tipo_de_material: mat.id_tipo_de_material,
            cantidad,
            estado: "BUENO",
            ag: '',
            ae: `AE${String(codigo_unico).padStart(3,'0')}`, 
            form_log: 'FORM_EXCEL'
          });
        }
      }
      if (materialesBolsa.length) {
        items.push({
          id_contenedor: 5, 
          id_departamento: dep?.id_departamento,
          id_municipio: mun?.id_municipio,
          codigo_unico: `${codigo_unico}_CO`, 
          materiales: materialesBolsa
        });
      }
    }
    for (const [codigo, cantidad] of cajasMap.entries()) {
      const { rows: [matBolsaCensal] } = await pool.query(
        "SELECT id_material, id_tipo_de_material FROM logistica.tabla_material WHERE LOWER(nombre_de_material)='bolsa censal'"
      );
      if (matBolsaCensal) {
        items.push({
          id_contenedor: 5, 
          id_departamento: null,
          id_municipio: null,
          codigo_unico: `${codigo}_CO`,
          materiales: [{
            id_material: matBolsaCensal.id_material,
            id_tipo_de_material: matBolsaCensal.id_tipo_de_material,
            cantidad, 
            estado: "BUENO",
            ag: `AG${String(codigo).padStart(3,'0')}`,
            ae: '',
            form_log: 'FORM_EXCEL'
          }]
        });
      }
    }
    req.body = { items, fecha_envio: new Date(), id_usuario: 3 };
    return createItem(req, res);
  } catch (err) {
    console.error(err);
    res.status(500).json({ message: "Error procesando Excel", error: err.message });
  }
};


const cargarJAGDesdeExcel = async (req, res) => {
  try {
    const file = req.file;
    const workbook = xlsx.readFile(file.path);
    const sheet = workbook.Sheets[workbook.SheetNames[0]];
    const rows = xlsx.utils.sheet_to_json(sheet);
    const cajasMap = new Map(); 
    const items = [];
    for (const row of rows) {
      const { nombre_departamento, nombre_municipio, codigo_unico, ...materialCols } = row;
      const { rows: [dep] } = await pool.query(
        "SELECT id_departamento FROM logistica.tabla_departamento WHERE LOWER(nombre_departamento)=LOWER($1)",
        [nombre_departamento]
      );
      const { rows: [mun] } = await pool.query(
        "SELECT id_municipio FROM logistica.tabla_municipio WHERE LOWER(nombre_municipio)=LOWER($1)",
        [nombre_municipio]
      );
      if (!cajasMap.has(codigo_unico)) {
        cajasMap.set(codigo_unico, 1);
      } else {
        cajasMap.set(codigo_unico, cajasMap.get(codigo_unico) + 1);
      }
      const materialesBolsa = [];
      for (const [col, val] of Object.entries(materialCols)) {
        let cantidad = Number(val);
        if (!cantidad || cantidad === 0) continue;
        cantidad = cantidad % 1 >= 0.51 ? Math.ceil(cantidad) : Math.floor(cantidad);
        const { rows: [mat] } = await pool.query(
          "SELECT id_material, id_tipo_de_material FROM logistica.tabla_material WHERE LOWER(nombre_de_material)=LOWER($1)",
          [col.toLowerCase()]
        );
        if (mat) {
          materialesBolsa.push({
            id_material: mat.id_material,
            id_tipo_de_material: mat.id_tipo_de_material,
            cantidad,
            estado: "BUENO",
            ag: '', 
            ae: `AE${String(codigo_unico).padStart(3,'0')}`, 
            form_log: 'FORM_EXCEL'
          });
        }
      }
      if (materialesBolsa.length) {
        items.push({
          id_contenedor: 7, 
          id_departamento: dep?.id_departamento,
          id_municipio: mun?.id_municipio,
          codigo_unico: `${codigo_unico}_JAG`, 
          materiales: materialesBolsa
        });
      }
    }
    for (const [codigo, cantidad] of cajasMap.entries()) {
      const { rows: [matBolsaCensal] } = await pool.query(
        "SELECT id_material, id_tipo_de_material FROM logistica.tabla_material WHERE LOWER(nombre_de_material)='bolsa censal'"
      );
      if (matBolsaCensal) {
        items.push({
          id_contenedor: 7, 
          id_departamento: null,
          id_municipio: null,
          codigo_unico: `${codigo}_JAG`, 
          materiales: [{
            id_material: matBolsaCensal.id_material,
            id_tipo_de_material: matBolsaCensal.id_tipo_de_material,
            cantidad, 
            estado: "BUENO",
            ag: `AG${String(codigo).padStart(3,'0')}`,
            ae: '',
            form_log: 'FORM_EXCEL'
          }]
        });
      }
    }
    req.body = { items, fecha_envio: new Date(), id_usuario: 3 };
    return createItem(req, res);
  } catch (err) {
    console.error(err);
    res.status(500).json({ message: "Error procesando Excel", error: err.message });
  }
};

const cargarCajaDesdeExcel = async (req, res) => {
  try {
    const file = req.file;
    const workbook = xlsx.readFile(file.path);
    const sheet = workbook.Sheets[workbook.SheetNames[0]];
    const rows = xlsx.utils.sheet_to_json(sheet);
    const cajasMap = new Map(); 
    const items = [];
    for (const row of rows) {
      const { nombre_departamento, nombre_municipio, codigo_unico, ...materialCols } = row;
      const { rows: [dep] } = await pool.query(
        "SELECT id_departamento FROM logistica.tabla_departamento WHERE LOWER(nombre_departamento)=LOWER($1)",
        [nombre_departamento]
      );
      const { rows: [mun] } = await pool.query(
        "SELECT id_municipio FROM logistica.tabla_municipio WHERE LOWER(nombre_municipio)=LOWER($1)",
        [nombre_municipio]
      );
      if (!cajasMap.has(codigo_unico)) {
        cajasMap.set(codigo_unico, 1);
      } else {
        cajasMap.set(codigo_unico, cajasMap.get(codigo_unico) + 1);
      }
      const materialesBolsa = [];
      for (const [col, val] of Object.entries(materialCols)) {
        let cantidad = Number(val);
        if (!cantidad || cantidad === 0) continue;
        cantidad = cantidad % 1 >= 0.51 ? Math.ceil(cantidad) : Math.floor(cantidad);
        const { rows: [mat] } = await pool.query(
          "SELECT id_material, id_tipo_de_material FROM logistica.tabla_material WHERE LOWER(nombre_de_material)=LOWER($1)",
          [col.toLowerCase()]
        );
        if (mat) {
          materialesBolsa.push({
            id_material: mat.id_material,
            id_tipo_de_material: mat.id_tipo_de_material,
            cantidad,
            estado: "BUENO",
            ag: '', 
            ae: `AG${String(codigo_unico).padStart(3,'0')}`, 
            form_log: 'FORM_EXCEL'
          });
        }
      }
      if (materialesBolsa.length) {
        items.push({
          id_contenedor: 1, 
          id_departamento: dep?.id_departamento,
          id_municipio: mun?.id_municipio,
          codigo_unico: codigo_unico,
          materiales: materialesBolsa
        });
      }
    }
    for (const [codigo, cantidad] of cajasMap.entries()) {
      const { rows: [matBolsaCensal] } = await pool.query(
        "SELECT id_material, id_tipo_de_material FROM logistica.tabla_material WHERE LOWER(nombre_de_material)='bolsa censal'"
      );
      if (matBolsaCensal) {
        items.push({
          id_contenedor: 1, 
          id_departamento: null,
          id_municipio: null,
          codigo_unico: codigo, 
          materiales: [{
            id_material: matBolsaCensal.id_material,
            id_tipo_de_material: matBolsaCensal.id_tipo_de_material,
            cantidad, 
            estado: "BUENO",
            ag: `AG${String(codigo).padStart(3,'0')}`,
            ae: '',
            form_log: 'FORM_EXCEL'
          }]
        });
      }
    }
    req.body = { items, fecha_envio: new Date(), id_usuario: 3 };
    return createItem(req, res);
  } catch (err) {
    console.error(err);
    res.status(500).json({ message: "Error procesando Excel", error: err.message });
  }
};

const getDetalleContenedor = async (req, res) => {
  try {
    const { id_contenedor } = req.params;
    const matsQuery = `
      SELECT DISTINCT mat.nombre_de_material
      FROM logistica.tabla_item_contenedor ic
      JOIN logistica.tabla_contenedor tc ON ic.id_contenedor = tc.id_contenedor
      JOIN logistica.tabla_despacho_detalle dd ON ic.id_item = dd.id_item
      JOIN logistica.tabla_material mat ON dd.id_material = mat.id_material
      WHERE tc.id_contenedor = $1
      ORDER BY mat.nombre_de_material;
    `;
    const { rows: materiales } = await pool.query(matsQuery, [id_contenedor]);
    const columnas = materiales.map(m =>
      `COALESCE(SUM(dd.cantidad_de_materiales_enviados_total) FILTER (WHERE mat.nombre_de_material = '${m.nombre_de_material}'), 0) AS "${m.nombre_de_material}"`
    ).join(",\n");
    const query = `
      SELECT 
        d.nombre_departamento,
        m.nombre_municipio,
        ic.codigo_unico,
        ${columnas}
      FROM logistica.tabla_item_contenedor ic
      JOIN logistica.tabla_contenedor tc ON ic.id_contenedor = tc.id_contenedor
      JOIN logistica.tabla_departamento d ON ic.id_departamento = d.id_departamento
      LEFT JOIN logistica.tabla_municipio m ON ic.id_municipio = m.id_municipio
      JOIN logistica.tabla_despacho_detalle dd ON ic.id_item = dd.id_item
      JOIN logistica.tabla_material mat ON dd.id_material = mat.id_material
      WHERE tc.id_contenedor = $1
      GROUP BY d.nombre_departamento, m.nombre_municipio, ic.codigo_unico
      ORDER BY d.nombre_departamento, m.nombre_municipio, ic.codigo_unico;
    `;
    const { rows } = await pool.query(query, [id_contenedor]);
    res.json({
      message: "Detalle del contenedor obtenido correctamente",
      data: rows,
    });
  } catch (error) {
    console.error("Error en getDetalleContenedor:", error);
    res.status(500).json({
      message: "Error interno al obtener detalle del contenedor",
      error: error.message,
    });
  }
};

const getDetalleMarcoMultiple = async (req, res) => {
  try {
    const { tipo } = req.params; 
    const matsQuery = `
      SELECT DISTINCT nombre_material
      FROM logistica.tabla_marco_material
      WHERE tipo = $1
      ORDER BY nombre_material;
    `;
    const { rows: materiales } = await pool.query(matsQuery, [tipo]);
    const columnas = materiales.map(m =>
      `COALESCE(SUM(mm.cantidad) FILTER (WHERE mm.nombre_material = '${m.nombre_material}'), 0) AS "${m.nombre_material}"`
    ).join(",\n");
    const query = `
      SELECT 
        mmu.nombre_departamento,
        mmu.nombre_municipio,
        mmu.codigo_unico,
        ${columnas}
      FROM logistica.tabla_marco_multiple mmu
      LEFT JOIN logistica.tabla_marco_material mm ON mm.id_marco = mmu.id_marco
      WHERE mmu.tipo = $1
      GROUP BY mmu.nombre_departamento, mmu.nombre_municipio, mmu.codigo_unico
      ORDER BY mmu.nombre_departamento, mmu.nombre_municipio, mmu.codigo_unico;
    `;
    const { rows } = await pool.query(query, [tipo]);
    res.json({
      message: `Detalle de tipo ${tipo} obtenido correctamente`,
      data: rows
    });
  } catch (error) {
    console.error("Error en getDetalleMarcoMultiple:", error);
    res.status(500).json({
      message: "Error interno al obtener detalle de marco múltiple",
      error: error.message
    });
  }
};


const cargarMarcoMultipleExcelCaja = async (req, res) => {
  try {
    const file = req.file;
    const workbook = xlsx.readFile(file.path);
    const sheet = workbook.Sheets[workbook.SheetNames[0]];
    const rows = xlsx.utils.sheet_to_json(sheet);
    for (const row of rows) {
      const {
        nombre_departamento,
        nombre_municipio,
        codigo_unico,
        ["Bolsa Enumerador"]: bolsaEnumerador,
        ["Bolsa Jefe Agropecuario"]: bolsaJefeAgro,
        ["Bolsa Centro Operativo"]: bolsaCentroOp
      } = row;
      const marcoRes = await pool.query(
        `INSERT INTO logistica.tabla_marco_multiple
          (codigo_unico, nombre_departamento, nombre_municipio, tipo)
          VALUES ($1, $2, $3, $4)
          RETURNING id_marco`,
        [codigo_unico, nombre_departamento, nombre_municipio, "AG"] 
      );
      const id_marco = marcoRes.rows[0].id_marco;
      const materiales = [
        { nombre: "Bolsa Enumerador", cantidad: bolsaEnumerador },
        { nombre: "Bolsa Jefe Agropecuario", cantidad: bolsaJefeAgro },
        { nombre: "Bolsa Centro Operativo", cantidad: bolsaCentroOp }
      ];
      for (const mat of materiales) {
        if (mat.cantidad && mat.cantidad > 0) {
          await pool.query(
            `INSERT INTO logistica.tabla_marco_material
              (id_marco, nombre_material, cantidad, tipo)
              VALUES ($1, $2, $3, $4)`,
            [id_marco, mat.nombre, mat.cantidad, "AG"] 
          );
        }
      }
    }
    res.status(200).json({ message: "Datos cargados correctamente desde Excel" });
  } catch (err) {
    console.error(err);
    res.status(500).json({
      message: "Error procesando Excel",
      error: err.message
    });
  }
};

const cargarMarcoMultipleExcelBolsa = async (req, res) => {
  try {
    const file = req.file;
    const workbook = xlsx.readFile(file.path);
    const sheet = workbook.Sheets[workbook.SheetNames[0]];
    const rows = xlsx.utils.sheet_to_json(sheet);
    for (const row of rows) {
      const {
        nombre_departamento,
        nombre_municipio,
        codigo_unico,
        ["Formulario de Planificación de la Enumeración"]: formularioEnumeracion,
        ["Acta de Planificación de la Enumeración"]: actaPlanificacion,
        ["Tableros"]: tableros,
        ["Mapa de Área Enumerada"]: mapaArea,
        ["Mapa con Listado de Productores"]: mapaProductores,
        ["Acta de Conformidad de la Comunidad"]: actaComunidad,
        ["Certificado de Cumplimiento Censal"]: certificadoCensal,
        ["Estuche (lapíz goma tajador)"]: estuche,
        ["Cuestionario UPA"]: cuestionarioUPA
      } = row;
      const marcoRes = await pool.query(
        `INSERT INTO logistica.tabla_marco_multiple
          (codigo_unico, nombre_departamento, nombre_municipio, tipo)
          VALUES ($1, $2, $3, $4)
          RETURNING id_marco`,
        [codigo_unico, nombre_departamento, nombre_municipio, "AE"]
      );
      const id_marco = marcoRes.rows[0].id_marco;
      const materiales = [
        { nombre: "Formulario de Planificación de la Enumeración", cantidad: formularioEnumeracion },
        { nombre: "Acta de Planificación de la Enumeración", cantidad: actaPlanificacion },
        { nombre: "Tableros", cantidad: tableros },
        { nombre: "Mapa de Área Enumerada", cantidad: mapaArea },
        { nombre: "Mapa con Listado de Productores", cantidad: mapaProductores },
        { nombre: "Acta de Conformidad de la Comunidad", cantidad: actaComunidad },
        { nombre: "Certificado de Cumplimiento Censal", cantidad: certificadoCensal },
        { nombre: "Estuche (lapíz goma tajador)", cantidad: estuche },
        { nombre: "Cuestionario UPA", cantidad: cuestionarioUPA }
      ];
      for (const mat of materiales) {
        if (mat.cantidad && mat.cantidad > 0) {
          let cantidadAjustada = mat.cantidad % 1 >= 0.51 
            ? Math.ceil(mat.cantidad) 
            : Math.floor(mat.cantidad);
          await pool.query(
            `INSERT INTO logistica.tabla_marco_material
              (id_marco, nombre_material, cantidad, tipo)
              VALUES ($1, $2, $3, $4)`,
            [id_marco, mat.nombre, cantidadAjustada, "AE"]
          );
        }
      }
    }
    res.status(200).json({ message: "Datos AE cargados correctamente desde Excel" });
  } catch (err) {
    console.error(err);
    res.status(500).json({
      message: "Error procesando Excel AE",
      error: err.message
    });
  }
};


const cargarMarcoMultipleExcelCentroOperativo = async (req, res) => {
  try {
    const file = req.file;
    const workbook = xlsx.readFile(file.path);
    const sheet = workbook.Sheets[workbook.SheetNames[0]];
    const rows = xlsx.utils.sheet_to_json(sheet);
    for (const row of rows) {
      const {
        nombre_departamento,
        nombre_municipio,
        codigo_unico,
        ["Formulario de Planificación de la Enumeración"]: formularioEnumeracion,
        ["Acta de Planificación de la Enumeración"]: actaPlanificacion,
        ["Tableros"]: tableros,
        ["Acta de Conformidad de la Comunidad"]: actaComunidad,
        ["Certificado de Cumplimiento Censal"]: certificadoCensal,
        ["Estuche (lapíz goma tajador)"]: estuche,
        ["Cuestionario UPA"]: cuestionarioUPA
      } = row;
      const marcoRes = await pool.query(
        `INSERT INTO logistica.tabla_marco_multiple
          (codigo_unico, nombre_departamento, nombre_municipio, tipo)
          VALUES ($1, $2, $3, $4)
          RETURNING id_marco`,
        [codigo_unico, nombre_departamento, nombre_municipio, "CO"]
      );
      const id_marco = marcoRes.rows[0].id_marco;
      const materiales = [
        { nombre: "Formulario de Planificación de la Enumeración", cantidad: formularioEnumeracion },
        { nombre: "Acta de Planificación de la Enumeración", cantidad: actaPlanificacion },
        { nombre: "Tableros", cantidad: tableros },
        { nombre: "Acta de Conformidad de la Comunidad", cantidad: actaComunidad },
        { nombre: "Certificado de Cumplimiento Censal", cantidad: certificadoCensal },
        { nombre: "Estuche (lapíz goma tajador)", cantidad: estuche },
        { nombre: "Cuestionario UPA", cantidad: cuestionarioUPA }
      ];
      for (const mat of materiales) {
        if (mat.cantidad && mat.cantidad > 0) {
          let cantidadAjustada = mat.cantidad % 1 >= 0.51 
            ? Math.ceil(mat.cantidad) 
            : Math.floor(mat.cantidad);
          await pool.query(
            `INSERT INTO logistica.tabla_marco_material
              (id_marco, nombre_material, cantidad, tipo)
              VALUES ($1, $2, $3, $4)`,
            [id_marco, mat.nombre, cantidadAjustada, "CO"]
          );
        }
      }
    }
    res.status(200).json({ message: "Datos CO cargados correctamente desde Excel" });
  } catch (err) {
    console.error(err);
    res.status(500).json({
      message: "Error procesando Excel CO",
      error: err.message
    });
  }
};

const cargarMarcoMultipleExcelJefeAG = async (req, res) => {
  try {
    const file = req.file;
    const workbook = xlsx.readFile(file.path);
    const sheet = workbook.Sheets[workbook.SheetNames[0]];
    const rows = xlsx.utils.sheet_to_json(sheet);
    for (const row of rows) {
      const {
        nombre_departamento,
        nombre_municipio,
        codigo_unico,
        ["Formulario de Planificación de la Enumeración"]: formularioEnumeracion,
        ["Tableros"]: tableros,
        ["Estuche (lapíz goma tajador)"]: estuche,
        ["Cuestionario Comunal"]: cuestionarioComunal,
        ["Mapa Jefe de Área Agropecuaria"]: mapaJefeArea,
        ["Mapa con Listado de Productores"]: mapaProductores
      } = row;
      const marcoRes = await pool.query(
        `INSERT INTO logistica.tabla_marco_multiple
          (codigo_unico, nombre_departamento, nombre_municipio, tipo)
          VALUES ($1, $2, $3, $4)
          RETURNING id_marco`,
        [codigo_unico, nombre_departamento, nombre_municipio, "JAG"]
      );
      const id_marco = marcoRes.rows[0].id_marco;
      const materiales = [
        { nombre: "Formulario de Planificación de la Enumeración", cantidad: formularioEnumeracion },
        { nombre: "Tableros", cantidad: tableros },
        { nombre: "Estuche (lapíz goma tajador)", cantidad: estuche },
        { nombre: "Cuestionario Comunal", cantidad: cuestionarioComunal },
        { nombre: "Mapa Jefe de Área Agropecuaria", cantidad: mapaJefeArea },
        { nombre: "Mapa con Listado de Productores", cantidad: mapaProductores }
      ];
      for (const mat of materiales) {
        if (mat.cantidad && mat.cantidad > 0) {
          let cantidadAjustada = mat.cantidad % 1 >= 0.51 
            ? Math.ceil(mat.cantidad) 
            : Math.floor(mat.cantidad);
          await pool.query(
            `INSERT INTO logistica.tabla_marco_material
              (id_marco, nombre_material, cantidad, tipo)
              VALUES ($1, $2, $3, $4)`,
            [id_marco, mat.nombre, cantidadAjustada, "JAG"]
          );
        }
      }
    }
    res.status(200).json({ message: "Datos JAG cargados correctamente desde Excel" });
  } catch (err) {
    console.error(err);
    res.status(500).json({
      message: "Error procesando Excel JAG",
      error: err.message
    });
  }
};

const cambiarEstadoItems = async (req, res) => {
  try {
    const { estado, codigos_unicos } = req.body;
    if (!estado || !codigos_unicos || !Array.isArray(codigos_unicos) || codigos_unicos.length === 0) {
      return res.status(400).json({ error: 'Debe enviar estado y un array de codigos_unicos' });
    }
    const estadosPermitidos = ['PENDIENTE', 'ARMADO', 'EN_TRANSITO', 'RETORNO'];
    if (!estadosPermitidos.includes(estado)) {
      return res.status(400).json({ error: `Estado no permitido. Válidos: ${estadosPermitidos.join(', ')}` });
    }
    const condicionesLike = codigos_unicos.map((c, idx) => `codigo_unico LIKE $${idx + 2} || '%'`).join(' OR ');
    const valores = [estado, ...codigos_unicos];
    const result = await pool.query(
      `UPDATE logistica.tabla_item_contenedor
        SET estado = $1
        WHERE ${condicionesLike}
        RETURNING id_item, codigo_unico, estado`,
      valores
    );
    res.status(200).json({
      mensaje: `Se actualizaron ${result.rowCount} items`,
      items_actualizados: result.rows
    });
  } catch (err) {
    console.error('Error cambiando estado de items:', err);
    res.status(500).json({ error: 'Error en el servidor al actualizar estado' });
  }
};

const actualizarRetornoDetalle = async (req, res) => {
  try {
    const { id_despacho_detalle, retorno, vacios, llenos, total, faltantes } = req.body;
    if (!id_despacho_detalle) {
      return res.status(400).json({ error: 'Debe enviar el id_despacho_detalle' });
    }
    const campos = { retorno, vacios, llenos, total, faltantes };
    const columnas = [];
    const valores = [];
    let contador = 1;
    for (const [campo, valor] of Object.entries(campos)) {
      if (valor !== undefined && valor !== null) {
        columnas.push(`${campo} = $${contador++}`);
        valores.push(valor);
      }
    }
    if (columnas.length === 0) {
      return res.status(400).json({ error: 'Debe enviar al menos un campo para actualizar' });
    }
    valores.push(id_despacho_detalle);
    const query = `
      UPDATE logistica.tabla_despacho_detalle
      SET ${columnas.join(', ')}
      WHERE id_despacho_detalle = $${contador}
      RETURNING id_despacho_detalle, retorno, vacios, llenos, total, faltantes;
    `;
    const result = await pool.query(query, valores);
    if (result.rowCount === 0) {
      return res.status(404).json({ error: 'No se encontró el registro con ese id_despacho_detalle' });
    }
    res.status(200).json({
      mensaje: 'Datos actualizados correctamente',
      detalle_actualizado: result.rows[0]
    });
  } catch (err) {
    console.error('Error actualizando datos de despacho_detalle:', err);
    res.status(500).json({ error: 'Error interno del servidor al actualizar los datos' });
  }
};

const actualizarObservacionItem = async (req, res) => {
  try {
    const { id_item, observacion } = req.body;
    if (!id_item) {
      return res.status(400).json({ error: 'Debe enviar el id_item' });
    }
    if (observacion === undefined || observacion === null) {
      return res.status(400).json({ error: 'Debe enviar la observacion' });
    }
    const query = `
      UPDATE logistica.tabla_item_contenedor
      SET observacion = $1
      WHERE id_item = $2
      RETURNING id_item, observacion;
    `;
    const valores = [observacion, id_item];
    const result = await pool.query(query, valores);
    if (result.rowCount === 0) {
      return res.status(404).json({ error: 'No se encontró el registro con ese id_item' });
    }
    res.status(200).json({
      mensaje: 'Observación actualizada correctamente',
      item_actualizado: result.rows[0]
    });
  } catch (err) {
    console.error('Error actualizando observación del item:', err);
    res.status(500).json({ error: 'Error interno del servidor al actualizar la observación' });
  }
};

module.exports = {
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
};
