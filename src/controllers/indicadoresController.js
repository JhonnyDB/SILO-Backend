const pool = require('../../db/db');
const axios = require('axios');

const Indicador_1 = async (req, res) => {
  try {
    const result = await pool.query(`
      WITH planificados AS (
        SELECT 
          nombre_material,
          tipo,
          SUM(cantidad) AS cantidad_planificada
        FROM logistica.tabla_marco_material
        GROUP BY nombre_material, tipo
      ),
      usados AS (
        SELECT 
          dd.id_material,
          ic.id_contenedor,
          ic.id_departamento,
          d.nombre_departamento,
          SUM(dd.cantidad_de_materiales_enviados_total) AS cantidad_usada
        FROM logistica.tabla_despacho_detalle dd
        INNER JOIN logistica.tabla_item_contenedor ic 
          ON dd.id_item = ic.id_item
        INNER JOIN logistica.tabla_departamento d
          ON ic.id_departamento = d.id_departamento
        WHERE ic.estado = 'ARMADO'
        GROUP BY dd.id_material, ic.id_contenedor, ic.id_departamento, d.nombre_departamento
      )
      SELECT
        pm.nombre_material AS nombre_de_material,
        m.id_material,
        m.cantidad_produccion,
        c.id_contenedor,
        c.nombre_contenedor,
        COALESCE(u.cantidad_usada, 0) AS cantidad_usada,
        COALESCE(pm.cantidad_planificada, 0) AS cantidad_planificada,
        u.id_departamento,
        u.nombre_departamento
      FROM planificados pm
      LEFT JOIN logistica.tabla_material m
        ON pm.nombre_material = m.nombre_de_material
      INNER JOIN logistica.tabla_contenedor c
        ON (
          (pm.tipo = 'AG'  AND REPLACE(UPPER(TRIM(c.nombre_contenedor)),' ','_') = 'CAJA')
      OR (pm.tipo = 'AE'  AND REPLACE(UPPER(TRIM(c.nombre_contenedor)),' ','_') = 'BOLSA')
      OR (pm.tipo = 'CO'  AND REPLACE(UPPER(TRIM(c.nombre_contenedor)),' ','_') = 'CENTRO_OPERATIVO')
      OR (pm.tipo = 'JAG' AND REPLACE(UPPER(TRIM(c.nombre_contenedor)),' ','_') = 'CAJA_JEFE_AG')
        )
      LEFT JOIN usados u
        ON u.id_contenedor = c.id_contenedor
      AND u.id_material = m.id_material
      ORDER BY c.nombre_contenedor, pm.nombre_material, u.nombre_departamento
    `);
    const todosMaterialesMap = {};
    result.rows.forEach(row => {
      const idCont = row.id_contenedor ?? 'NC'; 
      const idMat  = row.id_material ?? 'NM';  
      const nomMat = row.nombre_de_material ?? 'SIN_NOMBRE';
      const key = `${idCont}|${idMat}|${nomMat}`;
      if (!todosMaterialesMap[key]) {
        todosMaterialesMap[key] = {
          nombre_de_material: nomMat,
          id_material: row.id_material ?? null,
          cantidad_produccion: Number(row.cantidad_produccion || 0),
          id_contenedor: row.id_contenedor ?? null,
          nombre_contenedor: row.nombre_contenedor || 'SIN_CONTENEDOR',
          cantidad_planificada: Number(row.cantidad_planificada || 0),
          cantidad_usada: 0,
          detalle_por_departamento: []
        };
      }
      const cantidadActual = Number(row.cantidad_usada || 0);
      todosMaterialesMap[key].cantidad_usada += cantidadActual;
      if (row.id_departamento && row.nombre_departamento) {
        const depExistente = todosMaterialesMap[key].detalle_por_departamento
          .find(d => d.Departamento === row.nombre_departamento);
        if (depExistente) depExistente.cantidad += cantidadActual;
        else todosMaterialesMap[key].detalle_por_departamento.push({
          Departamento: row.nombre_departamento,
          cantidad: cantidadActual
        });
      }
    });
    const todosMateriales = Object.values(todosMaterialesMap);
    todosMateriales.forEach(m => {
      m.cantidad_pendiente = Math.max(m.cantidad_planificada - m.cantidad_usada, 0);
      m.enProduccion = m.cantidad_produccion > 0;
      m.pendiente = m.enProduccion && m.cantidad_pendiente > 0;
      m.recibidoCompleto = m.enProduccion && m.cantidad_pendiente === 0;
    });
    const resumenPorContenedor = {};
    ['CAJA','BOLSA','CENTRO_OPERATIVO','CAJA_JEFE_AG'].forEach(nombre => {
      resumenPorContenedor[nombre] = {
        total: 0,
        pendientes: 0,
        recibidos: 0,
        sin_produccion: 0,
        materiales: [],
        cantidad_planificada: 0,
        cantidad_usada: 0,
        cantidad_pendiente: 0,
        porcentaje_no_usado: 0,
        porcentaje_usado: 0,
        suma_porcentajes: 0
      };
    });
    todosMateriales.forEach(mat => {
      const keyCont = mat.nombre_contenedor || 'SIN_CONTENEDOR';
      if (!resumenPorContenedor[keyCont]) {
        resumenPorContenedor[keyCont] = {
          total: 0,
          pendientes: 0,
          recibidos: 0,
          sin_produccion: 0,
          materiales: [],
          cantidad_planificada: 0,
          cantidad_usada: 0,
          cantidad_pendiente: 0,
          porcentaje_no_usado: 0,
          porcentaje_usado: 0,
          suma_porcentajes: 0
        };
      }
      const cont = resumenPorContenedor[keyCont];
      cont.total += 1;
      cont.cantidad_planificada += mat.cantidad_planificada;
      cont.cantidad_usada += mat.cantidad_usada;
      cont.cantidad_pendiente += mat.cantidad_pendiente;
      if (!mat.enProduccion) cont.sin_produccion += 1;
      else if (mat.pendiente) cont.pendientes += 1;
      else if (mat.recibidoCompleto) cont.recibidos += 1;
      cont.materiales.push(mat);
    });
    Object.values(resumenPorContenedor).forEach(cont => {
      cont.porcentaje_no_usado = cont.cantidad_planificada > 0
        ? Number(((cont.cantidad_pendiente / cont.cantidad_planificada) * 100).toFixed(2))
        : 0;
      cont.porcentaje_usado = Number((100 - cont.porcentaje_no_usado).toFixed(2));
      cont.suma_porcentajes = Number((cont.porcentaje_no_usado + cont.porcentaje_usado).toFixed(2));
    });
    const totalPlanificado = todosMateriales.reduce((acc, m) => acc + m.cantidad_planificada, 0);
    const totalUsado       = todosMateriales.reduce((acc, m) => acc + m.cantidad_usada, 0);
    const totalPendiente   = todosMateriales.reduce((acc, m) => acc + m.cantidad_pendiente, 0);
    const porcentaje_no_usado_general = totalPlanificado > 0
      ? Number(((totalPendiente / totalPlanificado) * 100).toFixed(2))
      : 0;
    const porcentaje_usado_general = Number((100 - porcentaje_no_usado_general).toFixed(2));
    const suma_porcentajes_general = Number((porcentaje_no_usado_general + porcentaje_usado_general).toFixed(2));
    const materialesEnProduccion = todosMateriales.filter(m => m.enProduccion);
    const totalEnProduccion = materialesEnProduccion.length;
    const recepcionadosEnProduccion = materialesEnProduccion.filter(m => m.cantidad_usada > 0).length;
    const noRecepcionadosEnProduccion = totalEnProduccion - recepcionadosEnProduccion;
    const porcentaje_recepcionado_produccion = totalEnProduccion > 0
      ? Number(((recepcionadosEnProduccion / totalEnProduccion) * 100).toFixed(2))
      : 0;
    const porcentaje_no_recepcionado_produccion = Number((100 - porcentaje_recepcionado_produccion).toFixed(2));
    res.json({
      mensaje: 'Material pendiente por recepcionar, separado por tipo de contenedor',
      totalMaterialesUnicos: todosMateriales.length,
      totalPendientesUnicos: todosMateriales.filter(m => m.pendiente).length,
      totalRecibidosUnicos: todosMateriales.filter(m => m.recibidoCompleto).length,
      resumenGeneral: {
        cantidad_planificada: totalPlanificado,
        cantidad_usada: totalUsado,
        cantidad_pendiente: totalPendiente,
        porcentaje_no_usado: porcentaje_no_usado_general,
        porcentaje_usado: porcentaje_usado_general,
        suma_porcentajes: suma_porcentajes_general,
        materiales_en_produccion: totalEnProduccion,
        materiales_recepcionados_en_produccion: recepcionadosEnProduccion,
        materiales_no_recepcionados_en_produccion: noRecepcionadosEnProduccion,
        porcentaje_recepcionado_produccion,
        porcentaje_no_recepcionado_produccion
      },
      resumenPorContenedor
    });
  } catch (error) {
    console.error('Error al obtener materiales por contenedor:', error);
    res.status(500).json({ message: 'Error del servidor' });
  }
};

const Indicador_2 = async (req, res) => {
  try {
    const queryAgUnico = `
      SELECT DISTINCT vcam.ag_unico, td.nombre_departamento
      FROM marco_area.vw_ca_aes_6mpios vcam
      JOIN logistica.tabla_departamento td 
        ON LOWER(TRIM(td.nombre_departamento)) = LOWER(TRIM(vcam.depto)) 
      JOIN logistica.tabla_municipio tm 
        ON LOWER(TRIM(tm.nombre_municipio)) = LOWER(TRIM(vcam.mpio))
        AND tm.id_departamento = td.id_departamento
      WHERE vcam.ag_unico IS NOT NULL
      ORDER BY vcam.ag_unico;
    `;
    const agResult = await pool.query(queryAgUnico);
    const agUnicos = agResult.rows;
    const queryEstados = `
      SELECT ic.codigo_unico AS ag_unico, ic.estado
      FROM logistica.tabla_item_contenedor ic
      JOIN logistica.tabla_contenedor c ON ic.id_contenedor = c.id_contenedor
      WHERE c.nombre_contenedor = 'CAJA';
    `;
    const estadosResult = await pool.query(queryEstados);
    
    const estadoPorAg = {};
    estadosResult.rows.forEach(row => {
      if (!estadoPorAg[row.ag_unico] || row.estado === 'ARMADO') {
        estadoPorAg[row.ag_unico] = row.estado;
      }
    });
    const cajas = agUnicos.map(ag => ({
      ag_unico: ag.ag_unico,
      nombre_departamento: ag.nombre_departamento,
      estado_caja: estadoPorAg[ag.ag_unico] === 'ARMADO' ? 'ARMADA' : 'PENDIENTE'
    }));
    const cantidad_total_ag = cajas.length;
    const cantidad_cajas_armadas = cajas.filter(caja => caja.estado_caja === 'ARMADA').length;
    const cantidad_cajas_pendientes = cantidad_total_ag - cantidad_cajas_armadas;
    const porcentaje_general_armadas = Number(((cantidad_cajas_armadas / cantidad_total_ag) * 100).toFixed(2));
    const porcentaje_general_pendientes = Number(((cantidad_cajas_pendientes / cantidad_total_ag) * 100).toFixed(2));
    const pendientesPorDepartamento = {};
    cajas.forEach(caja => {
      const depto = caja.nombre_departamento;
      if (!pendientesPorDepartamento[depto]) {
        pendientesPorDepartamento[depto] = { total: 0, pendientes: 0 };
      }
      pendientesPorDepartamento[depto].total++;
      if (caja.estado_caja === 'PENDIENTE') pendientesPorDepartamento[depto].pendientes++;
    });
    const porcentaje_pendientes_departamento = Object.entries(pendientesPorDepartamento).map(
      ([departamento, datos]) => ({
        nombre_departamento: departamento,
        total_ag: datos.total,
        cajas_pendientes: datos.pendientes,
        porcentaje_pendientes: ((datos.pendientes / datos.total) * 100).toFixed(2)
      })
    );
    res.json({
      cantidad_total_ag,
      cantidad_cajas_armadas,
      cantidad_cajas_pendientes,
      porcentaje_general_armadas,
      porcentaje_general_pendientes,
      cajas,
      porcentaje_pendientes_departamento
    });
  } catch (error) {
    console.error('Error al obtener cajas armables:', error);
    res.status(500).json({ error: 'Error en el servidor' });
  }
};

const Indicador_3 = async (req, res) => {
  try {
    const result = await pool.query(`
      SELECT 
        m.id_material,
        m.nombre_de_material,
        m.cantidad_almacen,
        COALESCE(SUM(dd.cantidad_de_materiales_enviados_total), 0) AS cantidad_usada,
        ic.estado AS estado_caja
      FROM logistica.tabla_material m
      JOIN logistica.tabla_despacho_detalle dd
        ON m.id_material = dd.id_material
      JOIN logistica.tabla_item_contenedor ic
        ON dd.id_item = ic.id_item
      WHERE ic.id_contenedor = 1
      GROUP BY m.id_material, m.nombre_de_material, m.cantidad_almacen, ic.estado
      ORDER BY m.nombre_de_material ASC
    `);
    const materialesConEstado = result.rows.map(m => ({
      id_material: m.id_material,
      nombre_de_material: m.nombre_de_material,
      cantidad_almacen: Number(m.cantidad_almacen),
      cantidad_usada: Number(m.cantidad_usada),
      estado: ['ARMADO', 'EN_TRANSITO', 'RETORNO'].includes(m.estado_caja)
        ? 'ARMADO'
        : 'PENDIENTE'
    }));
    const totalUsados = materialesConEstado.length;
    const totalPendientes = materialesConEstado.filter(m => m.estado === 'PENDIENTE').length;
    const porcentaje_general_avance = totalUsados > 0
      ? parseFloat(((totalUsados - totalPendientes) / totalUsados * 100).toFixed(2))
      : 0;
    res.json({
      nombre_indicador: "Porcentaje general de materiales recepcionados",
      total_general: totalUsados,
      porcentaje_general_avance,
      materiales: materialesConEstado
    });
  } catch (error) {
    console.error('Error al obtener Indicador 3:', error);
    res.status(500).json({ error: 'Error del servidor en Indicador 3' });
  }
};

const Indicador_4 = async (req, res) => {
  try {
    const queryAgUnico = `
      SELECT DISTINCT vcam.ag_unico, td.nombre_departamento
      FROM marco_area.vw_ca_aes_6mpios vcam
      JOIN logistica.tabla_departamento td 
        ON LOWER(TRIM(td.nombre_departamento)) = LOWER(TRIM(vcam.depto)) 
      JOIN logistica.tabla_municipio tm 
        ON LOWER(TRIM(tm.nombre_municipio)) = LOWER(TRIM(vcam.mpio))
        AND tm.id_departamento = td.id_departamento
      WHERE vcam.ag_unico IS NOT NULL;
    `;
    const agResult = await pool.query(queryAgUnico);
    const agUnicos = agResult.rows;
    const queryEstados = `
      SELECT DISTINCT ic.codigo_unico, ic.estado, dpto.nombre_departamento
      FROM logistica.tabla_item_contenedor ic
      JOIN logistica.tabla_contenedor c ON ic.id_contenedor = c.id_contenedor
      JOIN logistica.tabla_departamento dpto ON ic.id_departamento = dpto.id_departamento
      WHERE c.nombre_contenedor = 'CAJA';
    `;
    const estadosResult = await pool.query(queryEstados);
    const estadoMap = new Map();
    estadosResult.rows.forEach(row => {
      estadoMap.set(row.codigo_unico, { estado: row.estado, departamento: row.nombre_departamento });
    });
    const cantidad_total_ag = agUnicos.length;
    const cantidad_cajas_armadas = agUnicos.filter(ag => {
      const estadoInfo = estadoMap.get(ag.ag_unico);
      return estadoInfo && ['ARMADO', 'EN_TRANSITO', 'RETORNO'].includes(estadoInfo.estado);
    }).length;
    const cantidad_cajas_no_armadas = cantidad_total_ag - cantidad_cajas_armadas;
    const porcentaje_armadas = cantidad_total_ag > 0
      ? parseFloat(((cantidad_cajas_armadas / cantidad_total_ag) * 100).toFixed(2))
      : 0;
    const detallePorDepartamento = [];
    const departamentos = [...new Set(agUnicos.map(a => a.nombre_departamento))];
    departamentos.forEach(dep => {
      const agsDepto = agUnicos.filter(a => a.nombre_departamento === dep);
      const planificadas = agsDepto.length;
      const armadas = agsDepto.filter(ag => {
        const estadoInfo = estadoMap.get(ag.ag_unico);
        return estadoInfo && ['ARMADO','EN_TRANSITO','RETORNO'].includes(estadoInfo.estado);
      }).length;
      const porcentaje = planificadas > 0 ? parseFloat(((armadas / planificadas) * 100).toFixed(2)) : 0;
      detallePorDepartamento.push({
        nombre_departamento: dep,
        cajas_planificadas: planificadas,
        cajas_armadas: armadas,
        cajas_pendientes: planificadas - armadas,
        porcentaje_armadas: porcentaje
      });
    });
    res.json({
      resumen: {
        nombre: "% Cajas Armadas",
        cajas_planificadas: cantidad_total_ag,
        cajas_armadas: cantidad_cajas_armadas,
        cajas_pendientes: cantidad_cajas_no_armadas,
        porcentaje_armadas
      },
      detalle_departamental: detallePorDepartamento
    });
  } catch (error) {
    console.error('Error al obtener Indicador 4:', error);
    res.status(500).json({ error: 'Error del servidor en Indicador 4' });
  }
};

const Indicador_5 = async (req, res) => {
  try {
    const agQuery = `
      SELECT DISTINCT vcam.ag_unico, td.nombre_departamento
      FROM marco_area.vw_ca_aes_6mpios vcam
      JOIN logistica.tabla_departamento td 
        ON LOWER(TRIM(td.nombre_departamento)) = LOWER(TRIM(vcam.depto)) 
      JOIN logistica.tabla_municipio tm 
        ON LOWER(TRIM(tm.nombre_municipio)) = LOWER(TRIM(vcam.mpio))
        AND tm.id_departamento = td.id_departamento
      WHERE vcam.ag_unico IS NOT NULL
      ORDER BY vcam.ag_unico;
    `;
    const agResult = await pool.query(agQuery);
    const agPlanificados = agResult.rows;
    const planificadosMap = new Map();
    agPlanificados.forEach(row => {
      if (!planificadosMap.has(row.nombre_departamento)) {
        planificadosMap.set(row.nombre_departamento, []);
      }
      planificadosMap.get(row.nombre_departamento).push(row.ag_unico);
    });
    const enviosQuery = `
      SELECT DISTINCT ON (re.codigo_unico_ag)
        td.nombre_departamento,
        re.codigo_unico_ag
      FROM logistica.recepcion_envio_caratulas re
      JOIN logistica.tabla_usuarios u
        ON re.id_usuario = u.id_usuario
      JOIN marco_area.vw_ca_aes_6mpios vcam
        ON re.codigo_unico_ag = vcam.ag_unico
      JOIN logistica.tabla_departamento td
        ON LOWER(TRIM(td.nombre_departamento)) = LOWER(TRIM(vcam.depto))
      JOIN logistica.tabla_municipio tm
        ON LOWER(TRIM(tm.nombre_municipio)) = LOWER(TRIM(vcam.mpio))
        AND tm.id_departamento = td.id_departamento
      WHERE re.estado_caratula = 'ENVIO'
        AND u.id_rol = 4
      ORDER BY re.codigo_unico_ag, re.fecha_de_creacion;
    `;
    const enviosResult = await pool.query(enviosQuery);
    const enviosMap = new Map();
    enviosResult.rows.forEach(row => {
      if (!enviosMap.has(row.nombre_departamento)) enviosMap.set(row.nombre_departamento, []);
      enviosMap.get(row.nombre_departamento).push(row.codigo_unico_ag);
    });
    const departamentos = [...new Set([...planificadosMap.keys(), ...enviosMap.keys()])];
    const detalle_departamental = departamentos.map(depto => {
      const planificadosArr = planificadosMap.get(depto) || [];
      const enviadasArr = enviosMap.get(depto) || [];
      const noEnviadasArr = planificadosArr.filter(c => !enviadasArr.includes(c));
      const cajasPlanificadas = planificadosArr.length;
      const cajasEnviadas = enviadasArr.length;
      const cajasPendientes = noEnviadasArr.length;
      const porcentaje = cajasPlanificadas > 0
        ? parseFloat(((cajasEnviadas / cajasPlanificadas) * 100).toFixed(2))
        : 0;
      return {
        nombre_departamento: depto,
        cajas_planificadas: cajasPlanificadas,
        cajas_enviadas: cajasEnviadas,
        cajas_pendientes: cajasPendientes,
        porcentaje_enviadas: porcentaje,
        enviadas: [...new Set(enviadasArr)],
        no_enviadas: [...new Set(noEnviadasArr)]
      };
    });
    const total_planificadas = detalle_departamental.reduce((sum, d) => sum + d.cajas_planificadas, 0);
    const total_enviadas = detalle_departamental.reduce((sum, d) => sum + d.cajas_enviadas, 0);
    const total_pendientes = total_planificadas - total_enviadas;
    const porcentaje_total = total_planificadas > 0
      ? parseFloat(((total_enviadas / total_planificadas) * 100).toFixed(2))
      : 0;
    res.json({
      resumen: {
        nombre: "% Cajas Enviadas",
        cajas_planificadas: total_planificadas,
        cajas_enviadas: total_enviadas,
        cajas_pendientes: total_pendientes,
        porcentaje_enviadas: porcentaje_total
      },
      detalle_departamental
    });
  } catch (error) {
    console.error('Error en Indicador 5:', error);
    res.status(500).json({ error: 'Error en el servidor en Indicador 5' });
  }
};

const Indicador_6 = async (req, res) => {
  try {
    const agPlanificadosQuery = `
      SELECT
        td.nombre_departamento,
        COUNT(DISTINCT vcam.ag_unico) AS cajas_planificadas,
        ARRAY_AGG(DISTINCT vcam.ag_unico) AS codigos_planificados
      FROM marco_area.vw_ca_aes_6mpios vcam
      JOIN logistica.tabla_departamento td
        ON LOWER(TRIM(td.nombre_departamento)) = LOWER(TRIM(vcam.depto))
      JOIN logistica.tabla_municipio tm
        ON LOWER(TRIM(tm.nombre_municipio)) = LOWER(TRIM(vcam.mpio))
        AND tm.id_departamento = td.id_departamento
      WHERE vcam.ag_unico IS NOT NULL
      GROUP BY td.nombre_departamento
      ORDER BY td.nombre_departamento;
    `;
    const agPlanificadosResult = await pool.query(agPlanificadosQuery);
    const planificadosMap = new Map();
    agPlanificadosResult.rows.forEach(row => {
      planificadosMap.set(row.nombre_departamento, {
        total: parseInt(row.cajas_planificadas),
        codigos: row.codigos_planificados
      });
    });
    const recepcionadasQuery = `
      SELECT DISTINCT ON (rec.codigo_unico_ag)
        td.nombre_departamento,
        rec.codigo_unico_ag
      FROM logistica.recepcion_envio_caratulas rec
      INNER JOIN logistica.tabla_usuarios u
        ON rec.id_usuario = u.id_usuario
      JOIN marco_area.vw_ca_aes_6mpios vcam
        ON rec.codigo_unico_ag = vcam.ag_unico
      JOIN logistica.tabla_departamento td
        ON LOWER(TRIM(td.nombre_departamento)) = LOWER(TRIM(vcam.depto))
      JOIN logistica.tabla_municipio tm
        ON LOWER(TRIM(tm.nombre_municipio)) = LOWER(TRIM(vcam.mpio))
        AND tm.id_departamento = td.id_departamento
      WHERE rec.estado_caratula = 'RECEPCION'
        AND u.id_rol = 2
      ORDER BY rec.codigo_unico_ag, rec.fecha_de_creacion;
    `;
    const recepcionResult = await pool.query(recepcionadasQuery);
    const recepcionMap = new Map();
    recepcionResult.rows.forEach(row => {
      if (!recepcionMap.has(row.nombre_departamento)) {
        recepcionMap.set(row.nombre_departamento, []);
      }
      recepcionMap.get(row.nombre_departamento).push(row.codigo_unico_ag);
    });
    const departamentos = [...new Set([...planificadosMap.keys(), ...recepcionMap.keys()])];
    const detalle_departamental = departamentos.map(depto => {
      const planData = planificadosMap.get(depto) || { total: 0, codigos: [] };
      const planificadas = planData.total;
      const codigosPlanificados = planData.codigos;
      const recepcionadasArr = recepcionMap.get(depto) || [];
      const noRecepcionadasArr = codigosPlanificados.filter(c => !recepcionadasArr.includes(c));
      const cajasRecepcionadas = recepcionadasArr.length;
      const cajasPendientes = noRecepcionadasArr.length;
      const porcentaje = planificadas > 0
        ? Math.min(100, parseFloat(((cajasRecepcionadas / planificadas) * 100).toFixed(2)))
        : 0;
      return {
        nombre_departamento: depto,
        cajas_planificadas: planificadas,
        cajas_recepcionadas: cajasRecepcionadas,
        cajas_pendientes: cajasPendientes,
        porcentaje_avance: porcentaje,
        recepcionadas: recepcionadasArr,
        no_recepcionadas: noRecepcionadasArr
      };
    });
    const total_planificadas = detalle_departamental.reduce((sum, d) => sum + d.cajas_planificadas, 0);
    const total_recepcionadas = detalle_departamental.reduce((sum, d) => sum + d.cajas_recepcionadas, 0);
    const total_pendientes = Math.max(0, total_planificadas - total_recepcionadas);
    const porcentaje_total = total_planificadas > 0
      ? Math.min(100, parseFloat(((total_recepcionadas / total_planificadas) * 100).toFixed(2)))
      : 0;
    res.json({
      resumen: {
        nombre: "% Cajas Recepcionadas",
        cajas_planificadas: total_planificadas,
        cajas_recepcionadas: total_recepcionadas,
        cajas_pendientes: total_pendientes,
        porcentaje_avance: porcentaje_total
      },
      detalle_departamental
    });
  } catch (error) {
    console.error('Error en Indicador 6:', error);
    res.status(500).json({ error: 'Error en el servidor al obtener Indicador 6' });
  }
};

const Indicador_7 = async (req, res) => {
  try {
    const query = `
      WITH movimientos AS (
        SELECT 
          r.codigo_unico_ag,
          r.id_usuario,
          u.id_rol,
          r.estado_caratula,
          r.fecha_hora_recepcion,
          r.fecha_hora_envio,
          r.id_departamento,
          d.nombre_departamento,
          ROW_NUMBER() OVER (
            PARTITION BY r.codigo_unico_ag, u.id_rol, r.estado_caratula
            ORDER BY r.fecha_de_creacion
          ) AS rn,
          (COALESCE(u.nombres, u.ap_paterno, u.ap_materno, '') || ' ' || COALESCE(u.ap_paterno, '')  || ' ' || COALESCE(u.ap_materno, ''))::text AS nombre_completo
        FROM logistica.recepcion_envio_caratulas r
        JOIN logistica.tabla_usuarios u ON r.id_usuario = u.id_usuario
        LEFT JOIN logistica.tabla_departamento d ON r.id_departamento = d.id_departamento
        WHERE r.codigo_unico_ag IS NOT NULL
      ),
      actores_primero AS (
        SELECT codigo_unico_ag, id_rol, estado_caratula, nombre_completo
        FROM movimientos
        WHERE rn = 1
      ),
      actores_segundo AS (
        SELECT codigo_unico_ag, id_rol, estado_caratula, nombre_completo
        FROM movimientos
        WHERE rn = 2
      ),
      ida AS (
        SELECT 
          codigo_unico_ag,
          MAX(CASE WHEN id_rol = 4 AND estado_caratula = 'RECEPCION' THEN 1 ELSE 0 END) AS log_nac_recepcion,
          MAX(CASE WHEN id_rol = 4 AND estado_caratula = 'ENVIO' THEN 1 ELSE 0 END) AS log_nac_envio,
          MAX(CASE WHEN id_rol = 2 AND estado_caratula = 'RECEPCION' THEN 1 ELSE 0 END) AS log_dep_recepcion,
          MAX(CASE WHEN id_rol = 2 AND estado_caratula = 'ENVIO' THEN 1 ELSE 0 END) AS log_dep_envio,
          MAX(CASE WHEN id_rol = 5 AND estado_caratula = 'RECEPCION' THEN 1 ELSE 0 END) AS utca_recepcion,
          MAX(CASE WHEN id_rol = 5 AND estado_caratula = 'ENVIO' THEN 1 ELSE 0 END) AS utca_envio,
          MAX(CASE WHEN id_rol = 6 AND estado_caratula = 'RECEPCION' THEN 1 ELSE 0 END) AS jefe_agro_recepcion,
          MAX(CASE WHEN id_rol = 6 AND estado_caratula = 'ENVIO' THEN 1 ELSE 0 END) AS jefe_agro_envio,
          MAX(id_departamento) AS id_departamento,
          MAX(nombre_departamento) AS nombre_departamento,
          MAX(CASE WHEN id_rol = 6 AND estado_caratula = 'ENVIO' THEN fecha_hora_envio END) AS jefe_envio_fecha
        FROM movimientos
        GROUP BY codigo_unico_ag
      ),
      retorno AS (
        SELECT 
          m.codigo_unico_ag,
          MAX(CASE WHEN id_rol = 6 AND estado_caratula = 'ENVIO' THEN 1 ELSE 0 END) AS jefe_agro_envio_ret,
          MAX(CASE WHEN id_rol = 5 AND rn > 1 THEN 1 ELSE 0 END) AS utca_recepcion_ret,
          MAX(CASE WHEN id_rol = 5 AND rn > 1 THEN 1 ELSE 0 END) AS utca_envio_ret,
          MAX(CASE WHEN id_rol = 2 AND rn > 1 THEN 1 ELSE 0 END) AS log_dep_recepcion_ret,
          MAX(CASE WHEN id_rol = 2 AND rn > 1 THEN 1 ELSE 0 END) AS log_dep_envio_ret,
          MAX(CASE WHEN id_rol = 4 AND rn > 1 THEN 1 ELSE 0 END) AS log_nac_recepcion_ret
        FROM movimientos m
        GROUP BY m.codigo_unico_ag
      )
      SELECT 
        i.codigo_unico_ag,
        i.id_departamento,
        i.nombre_departamento,
        i.log_nac_recepcion, i.log_nac_envio,
        i.log_dep_recepcion, i.log_dep_envio,
        i.utca_recepcion, i.utca_envio,
        i.jefe_agro_recepcion, i.jefe_agro_envio,
        r.jefe_agro_envio_ret,
        r.utca_recepcion_ret, r.utca_envio_ret,
        r.log_dep_recepcion_ret, r.log_dep_envio_ret,
        r.log_nac_recepcion_ret,
        ap_ln_rec.nombre_completo AS ln_recepcion_user,
        ap_ln_env.nombre_completo AS ln_envio_user,
        ap_ld_rec.nombre_completo AS ld_recepcion_user,
        ap_ld_env.nombre_completo AS ld_envio_user,
        ap_ut_rec.nombre_completo AS utca_recepcion_user,
        ap_ut_env.nombre_completo AS utca_envio_user,
        ap_jf_rec.nombre_completo AS jefe_recepcion_user,
        ap_jf_env.nombre_completo AS jefe_envio_user_first,
        as_ut_rec.nombre_completo AS utca_recepcion_user_2,
        as_ut_env.nombre_completo AS utca_envio_user_2,
        as_ld_rec.nombre_completo AS ld_recepcion_user_2,
        as_ld_env.nombre_completo AS ld_envio_user_2,
        as_ln_rec.nombre_completo AS ln_recepcion_user_2
      FROM ida i
      LEFT JOIN retorno r ON i.codigo_unico_ag = r.codigo_unico_ag
      LEFT JOIN actores_primero ap_ln_rec ON ap_ln_rec.codigo_unico_ag = i.codigo_unico_ag AND ap_ln_rec.id_rol = 4 AND ap_ln_rec.estado_caratula = 'RECEPCION'
      LEFT JOIN actores_primero ap_ln_env ON ap_ln_env.codigo_unico_ag = i.codigo_unico_ag AND ap_ln_env.id_rol = 4 AND ap_ln_env.estado_caratula = 'ENVIO'
      LEFT JOIN actores_primero ap_ld_rec ON ap_ld_rec.codigo_unico_ag = i.codigo_unico_ag AND ap_ld_rec.id_rol = 2 AND ap_ld_rec.estado_caratula = 'RECEPCION'
      LEFT JOIN actores_primero ap_ld_env ON ap_ld_env.codigo_unico_ag = i.codigo_unico_ag AND ap_ld_env.id_rol = 2 AND ap_ld_env.estado_caratula = 'ENVIO'
      LEFT JOIN actores_primero ap_ut_rec ON ap_ut_rec.codigo_unico_ag = i.codigo_unico_ag AND ap_ut_rec.id_rol = 5 AND ap_ut_rec.estado_caratula = 'RECEPCION'
      LEFT JOIN actores_primero ap_ut_env ON ap_ut_env.codigo_unico_ag = i.codigo_unico_ag AND ap_ut_env.id_rol = 5 AND ap_ut_env.estado_caratula = 'ENVIO'
      LEFT JOIN actores_primero ap_jf_rec ON ap_jf_rec.codigo_unico_ag = i.codigo_unico_ag AND ap_jf_rec.id_rol = 6 AND ap_jf_rec.estado_caratula = 'RECEPCION'
      LEFT JOIN actores_primero ap_jf_env ON ap_jf_env.codigo_unico_ag = i.codigo_unico_ag AND ap_jf_env.id_rol = 6 AND ap_jf_env.estado_caratula = 'ENVIO'
      LEFT JOIN actores_segundo as_ut_rec ON as_ut_rec.codigo_unico_ag = i.codigo_unico_ag AND as_ut_rec.id_rol = 5 AND as_ut_rec.estado_caratula = 'RECEPCION'
      LEFT JOIN actores_segundo as_ut_env ON as_ut_env.codigo_unico_ag = i.codigo_unico_ag AND as_ut_env.id_rol = 5 AND as_ut_env.estado_caratula = 'ENVIO'
      LEFT JOIN actores_segundo as_ld_rec ON as_ld_rec.codigo_unico_ag = i.codigo_unico_ag AND as_ld_rec.id_rol = 2 AND as_ld_rec.estado_caratula = 'RECEPCION'
      LEFT JOIN actores_segundo as_ld_env ON as_ld_env.codigo_unico_ag = i.codigo_unico_ag AND as_ld_env.id_rol = 2 AND as_ld_env.estado_caratula = 'ENVIO'
      LEFT JOIN actores_segundo as_ln_rec ON as_ln_rec.codigo_unico_ag = i.codigo_unico_ag AND as_ln_rec.id_rol = 4 AND as_ln_rec.estado_caratula = 'RECEPCION'
    `;
    const result = await pool.query(query);
    const registros = result.rows;
    const total_cajas = registros.length;
    const cajas_detalle = [];
    const devueltas_por_departamento = {};
    registros.forEach(c => {
      const depto = c.nombre_departamento || 'SIN DEPARTAMENTO';
      if (!devueltas_por_departamento[depto])
        devueltas_por_departamento[depto] = { devueltas: 0, total: 0 };
      devueltas_por_departamento[depto].total++;
      const movimientoValido = (flag, usuario) => flag === 1 && usuario;
      const flujo_ida = [
        { flag: c.log_nac_recepcion, user: c.ln_recepcion_user },
        { flag: c.log_nac_envio, user: c.ln_envio_user },
        { flag: c.log_dep_recepcion, user: c.ld_recepcion_user },
        { flag: c.log_dep_envio, user: c.ld_envio_user },
        { flag: c.utca_recepcion, user: c.utca_recepcion_user },
        { flag: c.utca_envio, user: c.utca_envio_user },
        { flag: c.jefe_agro_recepcion, user: c.jefe_recepcion_user }
      ];
      const flujo_retorno = [
        { flag: c.jefe_agro_envio_ret, user: c.jefe_envio_user_first },
        { flag: c.utca_recepcion_ret, user: c.utca_recepcion_user_2 },
        { flag: c.utca_envio_ret, user: c.utca_envio_user_2 },
        { flag: c.log_dep_recepcion_ret, user: c.ld_recepcion_user_2 },
        { flag: c.log_dep_envio_ret, user: c.ld_envio_user_2 },
        { flag: c.log_nac_recepcion_ret, user: c.ln_recepcion_user_2 }
      ];
      const total_movimientos =
        flujo_ida.filter(f => movimientoValido(f.flag, f.user)).length +
        flujo_retorno.filter(f => movimientoValido(f.flag, f.user)).length;
      const pasos_esperados = 13;
      const faltantes = Math.max(0, pasos_esperados - total_movimientos);
      const devuelta_completa = movimientoValido(c.log_nac_recepcion_ret, c.ln_recepcion_user_2);
      const caja_obj = {
        codigo_unico_ag: c.codigo_unico_ag,
        flujo_ida: {
          LOGISTICO_NACIONAL: {
            recepcion: movimientoValido(c.log_nac_recepcion, c.ln_recepcion_user) ? 1 : 0,
            recepcion_usuario: c.ln_recepcion_user || null,
            envio: movimientoValido(c.log_nac_envio, c.ln_envio_user) ? 1 : 0,
            envio_usuario: c.ln_envio_user || null
          },
          LOGISTICO_DEPARTAMENTAL: {
            recepcion: movimientoValido(c.log_dep_recepcion, c.ld_recepcion_user) ? 1 : 0,
            recepcion_usuario: c.ld_recepcion_user || null,
            envio: movimientoValido(c.log_dep_envio, c.ld_envio_user) ? 1 : 0,
            envio_usuario: c.ld_envio_user || null
          },
          UTCA: {
            recepcion: movimientoValido(c.utca_recepcion, c.utca_recepcion_user) ? 1 : 0,
            recepcion_usuario: c.utca_recepcion_user || null,
            envio: movimientoValido(c.utca_envio, c.utca_envio_user) ? 1 : 0,
            envio_usuario: c.utca_envio_user || null
          },
          JEFE_DE_AREA_AGROPECUARIA: {
            recepcion: movimientoValido(c.jefe_agro_recepcion, c.jefe_recepcion_user) ? 1 : 0,
            recepcion_usuario: c.jefe_recepcion_user || null
          }
        },
        flujo_retorno: {
          JEFE_DE_AREA_AGROPECUARIA: {
            envio: movimientoValido(c.jefe_agro_envio_ret, c.jefe_envio_user_first) ? 1 : 0,
            envio_usuario: c.jefe_envio_user_first || null
          },
          UTCA: {
            recepcion: movimientoValido(c.utca_recepcion_ret, c.utca_recepcion_user_2) ? 1 : 0,
            recepcion_usuario: c.utca_recepcion_user_2 || null,
            envio: movimientoValido(c.utca_envio_ret, c.utca_envio_user_2) ? 1 : 0,
            envio_usuario: c.utca_envio_user_2 || null
          },
          LOGISTICO_DEPARTAMENTAL: {
            recepcion: movimientoValido(c.log_dep_recepcion_ret, c.ld_recepcion_user_2) ? 1 : 0,
            recepcion_usuario: c.ld_recepcion_user_2 || null,
            envio: movimientoValido(c.log_dep_envio_ret, c.ld_envio_user_2) ? 1 : 0,
            envio_usuario: c.ld_envio_user_2 || null
          },
          LOGISTICO_NACIONAL: {
            recepcion: movimientoValido(c.log_nac_recepcion_ret, c.ln_recepcion_user_2) ? 1 : 0,
            recepcion_usuario: c.ln_recepcion_user_2 || null
          }
        },
        departamento: depto,
        total_movimientos,
        faltantes,
        devuelta_completa
      };
      if (devuelta_completa) devueltas_por_departamento[depto].devueltas++;
      cajas_detalle.push(caja_obj);
    });
    const cantidad_devueltas = cajas_detalle.filter(c => c.devuelta_completa).length;
    const cantidad_pendientes = total_cajas - cantidad_devueltas;
    const porcentajePorDepartamento = Object.entries(devueltas_por_departamento).map(([depto, data]) => ({
      departamento: depto,
      porcentaje_devueltas: data.total ? parseFloat(((data.devueltas / data.total) * 100).toFixed(2)) : 0
    }));
    const retornoPorDepartamento = Object.entries(devueltas_por_departamento).map(([depto, data]) => ({
      departamento: depto,
      deben_retornar: data.total,
      retornaron: data.devueltas
    }));
    res.json({
      resumen: [
        { nombre: 'Cajas Devueltas', cantidad_cajas_devueltas: cantidad_devueltas, porcentaje: total_cajas ? parseFloat(((cantidad_devueltas / total_cajas) * 100).toFixed(2)) : 0 },
        { nombre: 'Cajas Faltantes', cantidad_cajas_faltantes: cantidad_pendientes, porcentaje: total_cajas ? parseFloat(((cantidad_pendientes / total_cajas) * 100).toFixed(2)) : 0 }
      ],
      detalle: cajas_detalle,
      porcentaje_por_departamento: porcentajePorDepartamento,
      retorno_por_departamento: retornoPorDepartamento
    });
  } catch (error) {
    console.error('Error en Indicador 7:', error);
    res.status(500).json({ error: 'Error en el servidor' });
  }
};

const Indicador_8 = async (req, res) => {
  try {
    const materialesAGQuery = `
      SELECT 
        m.id_material,
        m.nombre_de_material,
        COALESCE(SUM(dd.cantidad_de_materiales_enviados_total), 0) AS cantidad_usada
      FROM logistica.tabla_material m
      JOIN logistica.tabla_despacho_detalle dd ON m.id_material = dd.id_material
      JOIN logistica.tabla_item_contenedor ic ON dd.id_item = ic.id_item
      WHERE LENGTH(ic.codigo_unico) = 5
        AND ic.estado = 'ARMADO'
      GROUP BY m.id_material, m.nombre_de_material
      ORDER BY m.nombre_de_material
    `;
    const materialesAEQuery = `
      SELECT 
        m.id_material,
        m.nombre_de_material,
        COALESCE(SUM(dd.cantidad_de_materiales_enviados_total), 0) AS cantidad_usada
      FROM logistica.tabla_material m
      JOIN logistica.tabla_despacho_detalle dd ON m.id_material = dd.id_material
      JOIN logistica.tabla_item_contenedor ic ON dd.id_item = ic.id_item
      WHERE LENGTH(ic.codigo_unico) = 7
        AND ic.estado = 'ARMADO'
      GROUP BY m.id_material, m.nombre_de_material
      ORDER BY m.nombre_de_material
    `;
    const [resAG, resAE] = await Promise.all([
      pool.query(materialesAGQuery),
      pool.query(materialesAEQuery)
    ]);
    const materialesTotales = [...resAG.rows, ...resAE.rows];
    const totalUsados = materialesTotales.length;
    const totalPendiente = materialesTotales.filter(m => Number(m.cantidad_usada) === 0).length;
    const porcentaje_general = totalUsados > 0
      ? Math.round(((totalUsados - totalPendiente) / totalUsados) * 10000) / 100
      : 0;
    const desglosePorDepartamento = {};
    const materialesDeptoQuery = `
      SELECT 
        td.nombre_departamento,
        m.id_material,
        m.nombre_de_material,
        COALESCE(SUM(dd.cantidad_de_materiales_enviados_total), 0) AS cantidad_usada
      FROM logistica.tabla_material m
      JOIN logistica.tabla_despacho_detalle dd ON m.id_material = dd.id_material
      JOIN logistica.tabla_item_contenedor ic ON dd.id_item = ic.id_item
      JOIN logistica.tabla_departamento td ON td.id_departamento = ic.id_departamento
      WHERE ic.estado = 'ARMADO'
      GROUP BY td.nombre_departamento, m.id_material, m.nombre_de_material
      ORDER BY td.nombre_departamento, m.nombre_de_material
    `;
    const resDepto = await pool.query(materialesDeptoQuery);
    resDepto.rows.forEach(mat => {
      const depto = mat.nombre_departamento;
      if (!desglosePorDepartamento[depto]) {
        desglosePorDepartamento[depto] = {
          materiales: [],
          total: 0,
          usados: 0,
          pendientes: 0,
          porcentaje: 0
        };
      }
      const usado = Number(mat.cantidad_usada) > 0;
      desglosePorDepartamento[depto].materiales.push({
        id_material: mat.id_material,
        nombre: mat.nombre_de_material,
        cantidad_usada: Number(mat.cantidad_usada)
      });
      desglosePorDepartamento[depto].total += 1;
      if (usado) desglosePorDepartamento[depto].usados += 1;
      else desglosePorDepartamento[depto].pendientes += 1;
    });
    Object.keys(desglosePorDepartamento).forEach(depto => {
      const d = desglosePorDepartamento[depto];
      d.porcentaje = d.total > 0 ? Math.round((d.usados / d.total) * 10000) / 100 : 0;
    });
    res.json({
      nombre_indicador: "Porcentaje general de materiales recepcionados",
      total_materiales: totalUsados,
      total_pendientes: totalPendiente,
      porcentaje_general,
      gauge: [
        { name: "Materiales recepcionados", value: porcentaje_general }
      ],
      AG: resAG.rows, 
      AE: resAE.rows,
      por_departamento: desglosePorDepartamento
    });
  } catch (error) {
    console.error("Error en Indicador 8:", error);
    res.status(500).json({ error: "Error al obtener indicador 8" });
  }
};

const Indicador_9 = async (req, res) => {
  try {
    const queryTotales = `
      WITH ultima_asignacion AS (
        SELECT DISTINCT ON (a.id_material)
          a.id_material,
          a.estado_asignacion
        FROM logistica.tabla_asignacion a
        ORDER BY a.id_material, a.fecha_de_creacion DESC
      )
      SELECT
        COUNT(m.id_material) AS total_tablets_registradas,
        COUNT(*) FILTER (WHERE ua.estado_asignacion = 'ASIGNADO') AS total_tablets_asignadas,
        COUNT(*) FILTER (WHERE ua.estado_asignacion = 'ASIGNADO') AS tablets_utilizadas,
        COUNT(*) FILTER (WHERE ua.estado_asignacion = 'DEVUELTO') AS tablets_devueltas,
        COUNT(*) FILTER (WHERE ua.estado_asignacion IS NULL) AS tablets_disponibles
      FROM logistica.tabla_material m
      LEFT JOIN ultima_asignacion ua ON m.id_material = ua.id_material
      WHERE m.id_tipo_de_material = 21;
    `;
    const resultTotales = await pool.query(queryTotales);
    const totales = resultTotales.rows[0];
    const totalRegistradas = parseInt(totales.total_tablets_registradas, 10);
    const totalAsignadas   = parseInt(totales.total_tablets_asignadas, 10);
    const utilizadas       = parseInt(totales.tablets_utilizadas, 10);
    const devueltas        = parseInt(totales.tablets_devueltas, 10);
    const disponibles      = parseInt(totales.tablets_disponibles, 10);
    const porcentaje_asignadas = totalRegistradas > 0
      ? ((totalAsignadas / totalRegistradas) * 100).toFixed(2)
      : "0.00";
    const porcentaje_no_asignadas = (100 - Number(porcentaje_asignadas)).toFixed(2);
    const queryListadoAsignadas = `
      WITH ultima_asignacion AS (
        SELECT DISTINCT ON (a.id_material)
          a.id_material,
          a.fecha_de_creacion AS fecha_asignacion,
          a.estado_asignacion
        FROM logistica.tabla_asignacion a
        ORDER BY a.id_material, a.fecha_de_creacion DESC
      )
      SELECT 
        m.id_material,
        m.nombre_de_material,
        ua.fecha_asignacion,
        ua.estado_asignacion
      FROM ultima_asignacion ua
      JOIN logistica.tabla_material m ON ua.id_material = m.id_material
      WHERE m.id_tipo_de_material = 21
        AND ua.estado_asignacion = 'ASIGNADO'
      ORDER BY ua.fecha_asignacion DESC;
    `;
    const resultAsignadas = await pool.query(queryListadoAsignadas);
    const queryListadoNoAsignadas = `
      SELECT 
        m.id_material,
        m.nombre_de_material
      FROM logistica.tabla_material m
      WHERE m.id_tipo_de_material = 21
        AND m.id_material NOT IN (
          SELECT DISTINCT id_material
          FROM logistica.tabla_asignacion
        )
      ORDER BY m.nombre_de_material;
    `;
    const resultNoAsignadas = await pool.query(queryListadoNoAsignadas);
    const queryListadoDevueltas = `
      WITH ultima_asignacion AS (
        SELECT DISTINCT ON (a.id_material)
          a.id_material,
          a.fecha_de_creacion AS fecha_asignacion,
          a.estado_asignacion,
          a.id_usuario
        FROM logistica.tabla_asignacion a
        ORDER BY a.id_material, a.fecha_de_creacion DESC
      )
      SELECT 
        m.id_material,
        m.nombre_de_material,
        ua.fecha_asignacion,
        ua.estado_asignacion,
        u.nombres || ' ' || u.ap_paterno || ' ' || u.ap_materno AS usuario,
        COALESCE(TRIM(UPPER(u.departamento)), 'SIN DEPARTAMENTO') AS departamento
      FROM ultima_asignacion ua
      JOIN logistica.tabla_material m ON ua.id_material = m.id_material
      JOIN logistica.tabla_usuarios u ON ua.id_usuario = u.id_usuario
      WHERE m.id_tipo_de_material = 21
        AND ua.estado_asignacion = 'DEVUELTO'
      ORDER BY ua.fecha_asignacion DESC;
    `;
    const resultDevueltas = await pool.query(queryListadoDevueltas);
    const queryTabletsPorPersona = `
      SELECT 
        u.id_usuario,
        u.nombres || ' ' || u.ap_paterno || ' ' || u.ap_materno AS usuario,
        COALESCE(TRIM(UPPER(u.departamento)), 'SIN DEPARTAMENTO') AS departamento,
        COUNT(a.id_asignacion) AS cantidad_tablets_asignadas
      FROM logistica.tabla_asignacion a
      INNER JOIN logistica.tabla_material m ON a.id_material = m.id_material
      INNER JOIN logistica.tabla_usuarios u ON a.id_usuario = u.id_usuario
      WHERE m.id_tipo_de_material = 21
        AND a.estado_asignacion = 'ASIGNADO'
      GROUP BY u.id_usuario, usuario, departamento
      ORDER BY usuario;
    `;
    const resultTabletsPorPersona = await pool.query(queryTabletsPorPersona);
    const queryTabletsPorDepartamento = `
      SELECT 
        COALESCE(TRIM(UPPER(u.departamento)), 'SIN DEPARTAMENTO') AS departamento,
        COUNT(a.id_asignacion) AS cantidad_tablets_asignadas,
        ROUND(
          (COUNT(a.id_asignacion)::decimal / NULLIF(${totalAsignadas},0)) * 100,
          2
        ) AS porcentaje_asignadas
      FROM logistica.tabla_asignacion a
      INNER JOIN logistica.tabla_material m ON a.id_material = m.id_material
      INNER JOIN logistica.tabla_usuarios u ON a.id_usuario = u.id_usuario
      WHERE m.id_tipo_de_material = 21
        AND a.estado_asignacion = 'ASIGNADO'
      GROUP BY UPPER(u.departamento)
      ORDER BY departamento;
    `;
    const resultTabletsPorDepartamento = await pool.query(queryTabletsPorDepartamento);
    const queryReporteAsignacionVsSalida = `
    WITH ultima_asignacion AS (
      SELECT DISTINCT ON (a.id_material)
        a.id_material,
        a.estado_asignacion
      FROM logistica.tabla_asignacion a
      ORDER BY a.id_material, a.fecha_de_creacion DESC
    ),
    salida_unica AS (
      SELECT DISTINCT ON (esm.id_material)
        esm.id_material,
        esm.id_departamento,
        esm.fecha_de_creacion AS fecha_salida
      FROM logistica.tabla_entrada_salida_de_materiales esm
      WHERE esm.tipo_de_accion = 'SALIDA_DE_MATERIAL'
      ORDER BY esm.id_material, esm.fecha_de_creacion ASC
    )
    SELECT 
      d.nombre_departamento AS departamento,
      COUNT(DISTINCT su.id_material) AS total_salidas,
      COUNT(DISTINCT CASE WHEN ua.estado_asignacion = 'ASIGNADO' THEN su.id_material END) AS total_asignadas,
      COUNT(DISTINCT su.id_material)
        - COUNT(DISTINCT CASE WHEN ua.estado_asignacion = 'ASIGNADO' THEN su.id_material END) AS inconsistencias
    FROM salida_unica su
    JOIN logistica.tabla_departamento d ON su.id_departamento = d.id_departamento
    LEFT JOIN ultima_asignacion ua ON su.id_material = ua.id_material
    WHERE su.id_material IN (
      SELECT id_material FROM logistica.tabla_material WHERE id_tipo_de_material = 21
    )
      -- 🔹 Excluir DEVUELTO de las inconsistencias
      AND (ua.estado_asignacion IS DISTINCT FROM 'DEVUELTO')
    GROUP BY d.nombre_departamento
    ORDER BY d.nombre_departamento;
    `;
    const resultReporteAsignacionVsSalida = await pool.query(queryReporteAsignacionVsSalida);
  const reporteConPorcentaje = resultReporteAsignacionVsSalida.rows.map(dep => {
  const total_salidas = parseInt(dep.total_salidas, 10);
  const total_asignadas = parseInt(dep.total_asignadas, 10);
  const inconsistencias = parseInt(dep.inconsistencias, 10);
  const porcentaje = total_salidas > 0
    ? Math.round((total_asignadas / total_salidas) * 100)
    : 0;
      return {
        departamento: dep.departamento,
        total_salidas,
        total_asignadas,
        inconsistencias,
        porcentaje_asignadas: porcentaje + '%' 
      };
    });
    res.json({
      totales: {
        nombre: 'Porcentaje de Tablets asignadas',
        tablets_registradas: totalRegistradas,
        tablets_asignadas: totalAsignadas,
        tablets_utilizadas: utilizadas,
        tablets_devueltas: devueltas,
        tablets_disponibles: disponibles,
        porcentaje_asignadas,
        porcentaje_no_asignadas
      },
      listado_tablets_asignadas: resultAsignadas.rows,
      listado_tablets_no_asignadas: resultNoAsignadas.rows,
      listado_tablets_devueltas: resultDevueltas.rows,
      tablets_por_persona: resultTabletsPorPersona.rows,
      tablets_por_departamento: resultTabletsPorDepartamento.rows,
      reporte_asignacion_vs_salida: reporteConPorcentaje
    });
  } catch (error) {
    console.error('Error en Indicador 9:', error);
    res.status(500).json({ error: 'Error en el servidor' });
  }
};

const Indicador_10 = async (req, res) => {
  try {
    const queryTotales = `
      SELECT
        COUNT(*) AS total_asignadas,
        COUNT(*) FILTER (WHERE a.estado_asignacion = 'DEVUELTO') AS devueltas,
        COUNT(*) FILTER (WHERE a.estado_asignacion != 'DEVUELTO') AS pendientes
      FROM logistica.tabla_asignacion a
      JOIN logistica.tabla_material m ON a.id_material = m.id_material
      WHERE m.id_tipo_de_material = 21
    `;
    const resultTotales = await pool.query(queryTotales);
    const totales = resultTotales.rows[0];
    const totalAsignadas = parseInt(totales.total_asignadas, 10);
    const devueltas = parseInt(totales.devueltas, 10);
    const pendientes = parseInt(totales.pendientes, 10);
    const porcentaje_pendientes = totalAsignadas > 0
      ? ((pendientes / totalAsignadas) * 100).toFixed(2)
      : "0.00";
    const porcentaje_devueltas = totalAsignadas > 0
      ? ((devueltas / totalAsignadas) * 100).toFixed(2)
      : "0.00";
    const queryPendientes = `
      SELECT 
        m.id_material,
        m.nombre_de_material,
        a.fecha_de_creacion AS fecha_asignacion,
        a.estado_asignacion
      FROM logistica.tabla_asignacion a
      JOIN logistica.tabla_material m ON a.id_material = m.id_material
      WHERE m.id_tipo_de_material = 21
        AND a.estado_asignacion != 'DEVUELTO'
      ORDER BY a.fecha_de_creacion DESC
    `;
    const resultPendientes = await pool.query(queryPendientes);
    const queryDevueltas = `
      SELECT 
        m.id_material,
        m.nombre_de_material,
        a.fecha_de_creacion AS fecha_asignacion,
        a.estado_asignacion
      FROM logistica.tabla_asignacion a
      JOIN logistica.tabla_material m ON a.id_material = m.id_material
      WHERE m.id_tipo_de_material = 21
        AND a.estado_asignacion = 'DEVUELTO'
      ORDER BY a.fecha_de_creacion DESC
    `;
    const resultDevueltas = await pool.query(queryDevueltas);
    res.json({
      totales: {
        nombre: 'Porcentaje de Tablets asignadas',
        total_asignadas: totalAsignadas,
        devueltas,
        pendientes,
        porcentaje_pendientes,
        porcentaje_devueltas
      },
      listado_pendientes: resultPendientes.rows,
      listado_devueltas: resultDevueltas.rows
    });
  } catch (error) {
    console.error('Error en Indicador 10:', error);
    res.status(500).json({ error: 'Error en el servidor' });
  }
};

const Indicador_11 = async (req, res) => {
  try {
    const query = `
      WITH recepcion_real AS (
        SELECT
          rec.codigo_unico_ag
        FROM logistica.recepcion_envio_caratulas rec
        INNER JOIN logistica.tabla_usuarios u 
          ON rec.id_usuario = u.id_usuario
        WHERE rec.codigo_unico_ag IS NOT NULL
          AND rec.estado_caratula = 'RECEPCION'
          AND u.id_rol = 2
        GROUP BY rec.codigo_unico_ag
      )
      SELECT
        td.nombre_departamento,
        tm.nombre_municipio,
        COUNT(DISTINCT vcam.ag_unico) AS cajas_planificadas,
        COUNT(DISTINCT rr.codigo_unico_ag) AS cajas_recepcionadas
      FROM marco_area.vw_ca_aes_6mpios vcam
      JOIN logistica.tabla_departamento td
        ON LOWER(TRIM(td.nombre_departamento)) = LOWER(TRIM(vcam.depto))
      JOIN logistica.tabla_municipio tm
        ON LOWER(TRIM(tm.nombre_municipio)) = LOWER(TRIM(vcam.mpio))
        AND tm.id_departamento = td.id_departamento
      LEFT JOIN recepcion_real rr
        ON rr.codigo_unico_ag = vcam.ag_unico
      WHERE vcam.ag_unico IS NOT NULL
      GROUP BY td.nombre_departamento, tm.nombre_municipio
      ORDER BY td.nombre_departamento, tm.nombre_municipio;
    `;

    const result = await pool.query(query);
    let total_planificadas = 0;
    let total_recepcionadas = 0;
    const datos = [];

    for (const row of result.rows) {
      const planificadas = parseInt(row.cajas_planificadas, 10);
      const recepcionadas = parseInt(row.cajas_recepcionadas, 10);
      const pendientes = planificadas - recepcionadas;
      const porcentaje_avance = planificadas > 0
        ? parseFloat(((recepcionadas / planificadas) * 100).toFixed(2))
        : 0;

      total_planificadas += planificadas;
      total_recepcionadas += recepcionadas;

      datos.push({
        departamento: row.nombre_departamento,
        municipio: row.nombre_municipio,
        cajas_planificadas: planificadas,
        cajas_recepcionadas: recepcionadas,
        cajas_pendientes: pendientes,
        porcentaje_avance
      });
    }

    const total_pendientes = total_planificadas - total_recepcionadas;
    const porcentaje_general_municipio = total_planificadas > 0
      ? parseFloat(((total_recepcionadas / total_planificadas) * 100).toFixed(2))
      : 0;

    res.json({
      nombre: "% cajas",
      resumen: "Porcentaje de cajas recepcionadas por municipio",
      porcentaje_general_municipio,
      cajas_planificadas: total_planificadas,
      cajas_recepcionadas: total_recepcionadas,
      cajas_pendientes: total_pendientes,
      datos
    });
  } catch (error) {
    console.error("Error en Indicador 11:", error);
    res.status(500).json({ error: "Error en el servidor para Indicador 11" });
  }
};

const Indicador_12 = async (req, res) => {
  try {
    const agPlanificadosQuery = `
      SELECT
        td.nombre_departamento,
        COUNT(DISTINCT vcam.ag_unico) AS cajas_planificadas,
        ARRAY_AGG(DISTINCT vcam.ag_unico) AS codigos_planificados
      FROM marco_area.vw_ca_aes_6mpios vcam
      JOIN logistica.tabla_departamento td
        ON LOWER(TRIM(td.nombre_departamento)) = LOWER(TRIM(vcam.depto))
      JOIN logistica.tabla_municipio tm
        ON LOWER(TRIM(tm.nombre_municipio)) = LOWER(TRIM(vcam.mpio))
        AND tm.id_departamento = td.id_departamento
      WHERE vcam.ag_unico IS NOT NULL
      GROUP BY td.nombre_departamento
      ORDER BY td.nombre_departamento;
    `;
    const agPlanificadosResult = await pool.query(agPlanificadosQuery);
    const planificadosMap = new Map();
    agPlanificadosResult.rows.forEach(row => {
      planificadosMap.set(row.nombre_departamento, {
        total: parseInt(row.cajas_planificadas),
        codigos: row.codigos_planificados
      });
    });
    const recepcionadasQuery = `
      SELECT DISTINCT ON (rec.codigo_unico_ag)
        td.nombre_departamento,
        rec.codigo_unico_ag
      FROM logistica.recepcion_envio_caratulas rec
      INNER JOIN logistica.tabla_usuarios u
        ON rec.id_usuario = u.id_usuario
      JOIN marco_area.vw_ca_aes_6mpios vcam
        ON rec.codigo_unico_ag = vcam.ag_unico
      JOIN logistica.tabla_departamento td
        ON LOWER(TRIM(td.nombre_departamento)) = LOWER(TRIM(vcam.depto))
      JOIN logistica.tabla_municipio tm
        ON LOWER(TRIM(tm.nombre_municipio)) = LOWER(TRIM(vcam.mpio))
        AND tm.id_departamento = td.id_departamento
      WHERE rec.estado_caratula = 'RECEPCION'
        AND u.id_rol = 6
      ORDER BY rec.codigo_unico_ag, rec.fecha_de_creacion;
    `;
    const recepcionResult = await pool.query(recepcionadasQuery);
    const recepcionMap = new Map();
    recepcionResult.rows.forEach(row => {
      if (!recepcionMap.has(row.nombre_departamento)) {
        recepcionMap.set(row.nombre_departamento, []);
      }
      recepcionMap.get(row.nombre_departamento).push(row.codigo_unico_ag);
    });
    const departamentos = [...new Set([...planificadosMap.keys(), ...recepcionMap.keys()])];
    const detalle_departamental = departamentos.map(depto => {
      const planData = planificadosMap.get(depto) || { total: 0, codigos: [] };
      const planificadas = planData.total;
      const codigosPlanificados = planData.codigos;
      const recepcionadasArr = recepcionMap.get(depto) || [];
      const noRecepcionadasArr = codigosPlanificados.filter(c => !recepcionadasArr.includes(c));
      const cajasRecepcionadas = recepcionadasArr.length;
      const cajasPendientes = noRecepcionadasArr.length;
      const porcentaje = planificadas > 0
        ? Math.min(100, parseFloat(((cajasRecepcionadas / planificadas) * 100).toFixed(2)))
        : 0;
      return {
        nombre_departamento: depto,
        cajas_planificadas: planificadas,
        cajas_recepcionadas: cajasRecepcionadas,
        cajas_pendientes: cajasPendientes,
        porcentaje_avance: porcentaje,
        recepcionadas: recepcionadasArr,
        no_recepcionadas: noRecepcionadasArr
      };
    });
    const total_planificadas = detalle_departamental.reduce((sum, d) => sum + d.cajas_planificadas, 0);
    const total_recepcionadas = detalle_departamental.reduce((sum, d) => sum + d.cajas_recepcionadas, 0);
    const total_pendientes = Math.max(0, total_planificadas - total_recepcionadas);
    const porcentaje_total = total_planificadas > 0
      ? Math.min(100, parseFloat(((total_recepcionadas / total_planificadas) * 100).toFixed(2)))
      : 0;
    res.json({
      resumen: {
        nombre: "% Cajas Recepcionadas",
        cajas_planificadas: total_planificadas,
        cajas_recepcionadas: total_recepcionadas,
        cajas_pendientes: total_pendientes,
        porcentaje_avance: porcentaje_total
      },
      detalle_departamental
    });
  } catch (error) {
    console.error('Error en Indicador 31 :', error);
    res.status(500).json({ error: 'Error en el servidor al obtener Indicador 6' });
  }
};


const Indicador_13 = async (req, res) => {
  try {
    const agPlanificadosQuery = `
      SELECT
        td.nombre_departamento,
        COUNT(DISTINCT vcam.ae_unico) AS bolsas_planificadas,
        ARRAY_AGG(DISTINCT vcam.ae_unico) AS codigos_planificados
      FROM marco_area.vw_ca_aes_6mpios vcam
      JOIN logistica.tabla_departamento td
        ON LOWER(TRIM(td.nombre_departamento)) = LOWER(TRIM(vcam.depto))
      JOIN logistica.tabla_municipio tm
        ON LOWER(TRIM(tm.nombre_municipio)) = LOWER(TRIM(vcam.mpio))
        AND tm.id_departamento = td.id_departamento
      WHERE vcam.ae_unico IS NOT NULL
      GROUP BY td.nombre_departamento
      ORDER BY td.nombre_departamento;
    `;
    const agPlanificadosResult = await pool.query(agPlanificadosQuery);
    const planificadosMap = new Map();
    agPlanificadosResult.rows.forEach(row => {
      planificadosMap.set(row.nombre_departamento, {
        total: parseInt(row.bolsas_planificadas),
        codigos: row.codigos_planificados
      });
    });
    const recepcionadasQuery = `
      SELECT DISTINCT ON (rec.codigo_unico_ae)
        td.nombre_departamento,
        rec.codigo_unico_ae
      FROM logistica.recepcion_envio_caratulas rec
      INNER JOIN logistica.tabla_usuarios u
        ON rec.id_usuario = u.id_usuario
      JOIN marco_area.vw_ca_aes_6mpios vcam
        ON rec.codigo_unico_ae = vcam.ae_unico
      JOIN logistica.tabla_departamento td
        ON LOWER(TRIM(td.nombre_departamento)) = LOWER(TRIM(vcam.depto))
      JOIN logistica.tabla_municipio tm
        ON LOWER(TRIM(tm.nombre_municipio)) = LOWER(TRIM(vcam.mpio))
        AND tm.id_departamento = td.id_departamento
      WHERE rec.estado_caratula = 'RECEPCION'
        AND u.id_rol = 3
      ORDER BY rec.codigo_unico_ae, rec.fecha_de_creacion;
    `;
    const recepcionResult = await pool.query(recepcionadasQuery);
    const recepcionMap = new Map();
    recepcionResult.rows.forEach(row => {
      if (!recepcionMap.has(row.nombre_departamento)) {
        recepcionMap.set(row.nombre_departamento, []);
      }
      recepcionMap.get(row.nombre_departamento).push(row.codigo_unico_ae);
    });
    const departamentos = [...new Set([...planificadosMap.keys(), ...recepcionMap.keys()])];
    const detalle_departamental = departamentos.map(depto => {
      const planData = planificadosMap.get(depto) || { total: 0, codigos: [] };
      const planificadas = planData.total;
      const codigosPlanificados = planData.codigos;
      const recepcionadasArr = recepcionMap.get(depto) || [];
      const noRecepcionadasArr = codigosPlanificados.filter(c => !recepcionadasArr.includes(c));
      const cajasRecepcionadas = recepcionadasArr.length;
      const cajasPendientes = noRecepcionadasArr.length;
      const porcentaje = planificadas > 0
        ? Math.min(100, parseFloat(((cajasRecepcionadas / planificadas) * 100).toFixed(2)))
        : 0;
      return {
        nombre_departamento: depto,
        bolsas_planificadas: planificadas,
        bolsas_recepcionadas: cajasRecepcionadas,
        bolsas_pendientes: cajasPendientes,
        porcentaje_avance: porcentaje,
        recepcionadas: recepcionadasArr,
        no_recepcionadas: noRecepcionadasArr
      };
    });
    const total_planificadas = detalle_departamental.reduce((sum, d) => sum + d.bolsas_planificadas, 0);
    const total_recepcionadas = detalle_departamental.reduce((sum, d) => sum + d.bolsas_recepcionadas, 0);
    const total_pendientes = Math.max(0, total_planificadas - total_recepcionadas);
    const porcentaje_total = total_planificadas > 0
      ? Math.min(100, parseFloat(((total_recepcionadas / total_planificadas) * 100).toFixed(2)))
      : 0;
    res.json({
      resumen: {
        nombre: "% Bolsas Recepcionadas",
        bolsas_planificadas: total_planificadas,
        bolsas_recepcionadas: total_recepcionadas,
        bolsas_pendientes: total_pendientes,
        porcentaje_avance: porcentaje_total
      },
      detalle_departamental
    });
  } catch (error) {
    console.error('Error en Indicador 31 :', error);
    res.status(500).json({ error: 'Error en el servidor al obtener Indicador 6' });
  }
};


const Indicador_14 = async (req, res) => {
  try {
    const movimientosCTE = `
      WITH movimientos AS (
        SELECT 
          rec.codigo_unico_ag,
          rec.estado_caratula,
          rec.fecha_de_creacion,
          ROW_NUMBER() OVER (
            PARTITION BY rec.codigo_unico_ag 
            ORDER BY rec.fecha_de_creacion DESC, rec.id_recepcion_envio DESC
          ) AS rn,
          COUNT(*) OVER (PARTITION BY rec.codigo_unico_ag) AS total_registros
        FROM logistica.recepcion_envio_caratulas rec
        WHERE rec.codigo_unico_ag IS NOT NULL
      )
      SELECT 
        m.codigo_unico_ag,
        m.total_registros,
        m.estado_caratula AS ultimo_estado,
        vcam.depto AS departamento
      FROM movimientos m
      JOIN marco_area.vw_ca_aes_6mpios vcam
        ON vcam.ag_unico = m.codigo_unico_ag
      WHERE m.rn = 1
    `;
    const movResult = await pool.query(movimientosCTE);
    const todas = movResult.rows;
    const retornadas = [];
    const pendientes = [];
    const deptoResumen = {};
    for (const { codigo_unico_ag, total_registros, ultimo_estado, departamento } of todas) {
      const registros = parseInt(total_registros, 10);
      const estado = (ultimo_estado || '').trim().toUpperCase();
      const faltantes = Math.max(8 - registros, 0);
      const item = { codigo_unico_ag, registros, ultimo_estado: estado, faltantes, departamento };
      if (!deptoResumen[departamento]) {
        deptoResumen[departamento] = { planificadas: 0, retornadas: 0 };
      }
      deptoResumen[departamento].planificadas += 1;
      if (registros >= 8 && estado === 'RECEPCION') {
        retornadas.push(item);
        deptoResumen[departamento].retornadas += 1;
      } else {
        pendientes.push(item);
      }
    }
    const totalCajas = todas.length;
    const cntRet = retornadas.length;
    const cntPen = pendientes.length;
    const pctRet = totalCajas > 0 ? parseFloat(((cntRet / totalCajas) * 100).toFixed(2)) : 0;
    const pctPen = totalCajas > 0 ? parseFloat(((cntPen / totalCajas) * 100).toFixed(2)) : 0;
    const detalle_departamental = Object.entries(deptoResumen).map(
      ([depto, { planificadas, retornadas }]) => {
        const pen = planificadas - retornadas;
        const pct = planificadas > 0
          ? parseFloat(((retornadas / planificadas) * 100).toFixed(2))
          : 0;
        return {
          departamento: depto,
          cajas_planificadas: planificadas,
          cajas_retorno: retornadas,
          cajas_pendientes: pen,
          porcentaje_retorno: pct
        };
      }
    );
    res.json({
      resumen: [
        { nombre: 'Cajas Retornadas', cantidad: cntRet, porcentaje: pctRet },
      ],
      detalle: {
        retornadas,
        pendientes
      },
      detalle_departamental
    });
  } catch (error) {
    console.error('Error en Indicador 14:', error);
    res.status(500).json({ error: 'Error en el servidor para Indicador 14' });
  }
};

const Indicador_15 = async (req, res) => {
  try {
    const query = `
      WITH base AS (
        SELECT
          td.nombre_departamento,
          vcam.ag_unico
        FROM marco_area.vw_ca_aes_6mpios vcam
        JOIN logistica.tabla_departamento td
          ON LOWER(TRIM(td.nombre_departamento)) = LOWER(TRIM(vcam.depto))
        JOIN logistica.tabla_municipio tm
          ON LOWER(TRIM(tm.nombre_municipio)) = LOWER(TRIM(vcam.mpio))
          AND tm.id_departamento = td.id_departamento
        WHERE vcam.ag_unico IS NOT NULL
      ),
      movimientos AS (
        SELECT 
          rec.codigo_unico_ag,
          SUM(CASE WHEN rec.estado_caratula = 'ENVIO' THEN 1 ELSE 0 END) AS total_envios,
          COUNT(DISTINCT CASE WHEN rec.estado_caratula = 'RECEPCION' AND u.id_rol = 2 THEN rec.codigo_unico_ag END) AS total_recepciones,
          COUNT(
            DISTINCT CASE
              WHEN rec.estado_caratula = 'RECEPCION'
                AND u.id_rol = 4
                AND (
                  SELECT COUNT(*)
                  FROM logistica.recepcion_envio_caratulas sub
                  JOIN logistica.tabla_usuarios usub ON sub.id_usuario = usub.id_usuario
                  WHERE sub.codigo_unico_ag = rec.codigo_unico_ag
                    AND usub.id_rol = 4
                    AND sub.estado_caratula = 'RECEPCION'
                    AND sub.fecha_de_creacion <= rec.fecha_de_creacion
                ) = 2
              THEN rec.codigo_unico_ag
            END
          ) AS total_retorno
        FROM logistica.recepcion_envio_caratulas rec
        LEFT JOIN logistica.tabla_usuarios u 
          ON rec.id_usuario = u.id_usuario
        WHERE rec.codigo_unico_ag IS NOT NULL
        GROUP BY rec.codigo_unico_ag
      ),
      cajas_armadas AS (
        SELECT
          dpto.nombre_departamento,
          COUNT(DISTINCT ic.codigo_unico) AS cajas_armadas
        FROM logistica.tabla_item_contenedor ic
        JOIN logistica.tabla_contenedor c ON ic.id_contenedor = c.id_contenedor
        JOIN logistica.tabla_departamento dpto ON ic.id_departamento = dpto.id_departamento
        WHERE c.nombre_contenedor = 'CAJA'
          AND ic.estado = 'ARMADO'
        GROUP BY dpto.nombre_departamento
      )
      SELECT
        b.nombre_departamento,
        COUNT(DISTINCT b.ag_unico) AS cajas_planificadas,
        COUNT(DISTINCT CASE WHEN m.total_recepciones >= 1 THEN b.ag_unico END) AS cajas_recepcionadas,
        COUNT(DISTINCT CASE WHEN m.total_envios > 0 THEN b.ag_unico END) AS cajas_enviadas,
        COUNT(DISTINCT CASE WHEN m.total_retorno >= 1 THEN b.ag_unico END) AS cajas_retorno,
        COALESCE(ca.cajas_armadas, 0) AS cajas_armadas
      FROM base b
      LEFT JOIN movimientos m ON m.codigo_unico_ag = b.ag_unico
      LEFT JOIN cajas_armadas ca ON ca.nombre_departamento = b.nombre_departamento
      GROUP BY b.nombre_departamento, ca.cajas_armadas
      ORDER BY b.nombre_departamento;
    `;
    const result = await pool.query(query);
    let total_planificadas = 0;
    let total_armadas = 0;
    let total_enviadas = 0;
    let total_recepcionadas = 0;
    let total_retorno = 0;
    const detalle = result.rows.map(dep => {
      const planificadas = parseInt(dep.cajas_planificadas, 10);
      const armadas = parseInt(dep.cajas_armadas, 10);
      const enviadas = parseInt(dep.cajas_enviadas, 10);
      const recepcionadas = parseInt(dep.cajas_recepcionadas, 10);
      const retorno = parseInt(dep.cajas_retorno, 10);
      total_planificadas += planificadas;
      total_armadas += armadas;
      total_enviadas += enviadas;
      total_recepcionadas += recepcionadas;
      total_retorno += retorno;
      return {
        ...dep,
        porcentaje_armadas: planificadas > 0 ? parseFloat(((armadas / planificadas) * 100).toFixed(2)) : 0,
        porcentaje_enviadas: planificadas > 0 ? parseFloat(((enviadas / planificadas) * 100).toFixed(2)) : 0,
        porcentaje_recepcionadas: planificadas > 0 ? parseFloat(((recepcionadas / planificadas) * 100).toFixed(2)) : 0,
        porcentaje_retorno: planificadas > 0 ? parseFloat(((retorno / planificadas) * 100).toFixed(2)) : 0,
        cajas_pendientes_armar: planificadas - armadas,
        cajas_pendientes_enviar: planificadas - enviadas,
        cajas_pendientes_recepcionar: planificadas - recepcionadas,
        cajas_pendientes_retorno: planificadas - retorno
      };
    });
    const totales = {
      cajas_planificadas: total_planificadas,
      cajas_armadas: total_armadas,
      cajas_enviadas: total_enviadas,
      cajas_recepcionadas: total_recepcionadas,
      cajas_retorno: total_retorno,
      porcentaje_armadas: total_planificadas > 0 ? parseFloat(((total_armadas / total_planificadas) * 100).toFixed(2)) : 0,
      porcentaje_enviadas: total_planificadas > 0 ? parseFloat(((total_enviadas / total_planificadas) * 100).toFixed(2)) : 0,
      porcentaje_recepcionadas: total_planificadas > 0 ? parseFloat(((total_recepcionadas / total_planificadas) * 100).toFixed(2)) : 0,
      porcentaje_retorno: total_planificadas > 0 ? parseFloat(((total_retorno / total_planificadas) * 100).toFixed(2)) : 0,
      cajas_pendientes_armar: total_planificadas - total_armadas,
      cajas_pendientes_enviar: total_planificadas - total_enviadas,
      cajas_pendientes_recepcionar: total_planificadas - total_recepcionadas,
      cajas_pendientes_retorno: total_planificadas - total_retorno
    };
    res.status(200).json({
      nombre: 'Indicador 15 - Cajas por departamento',
      detalle_departamental: detalle,
      totales
    });
  } catch (error) {
    console.error('Error al obtener Indicador 15:', error);
    res.status(500).json({ error: 'Error del servidor en Indicador 15' });
  }
};

const Indicador_16 = async (req, res) => {
  try {
    const query = `
      -- Rango de fechas base
      WITH fechas AS (
        SELECT generate_series(
          (SELECT MIN(fecha_de_creacion::date) FROM logistica.recepcion_envio_caratulas WHERE codigo_unico_ag IS NOT NULL),
          (SELECT MAX(fecha_de_creacion::date) FROM logistica.recepcion_envio_caratulas WHERE codigo_unico_ag IS NOT NULL),
          interval '1 day'
        )::date AS fecha
      ),
      planificado AS (
        SELECT 
          fecha_de_creacion::date AS fecha,
          COUNT(DISTINCT codigo_unico_ag) AS cantidad
        FROM logistica.recepcion_envio_caratulas
        WHERE codigo_unico_ag IS NOT NULL
        GROUP BY fecha
      ),
      armado_real AS (
        SELECT 
          MIN(fecha_de_creacion)::date AS fecha_armado,
          codigo_unico_ag
        FROM logistica.recepcion_envio_caratulas
        WHERE codigo_unico_ag IS NOT NULL
        GROUP BY codigo_unico_ag
      ),
      armado_real_diario AS (
        SELECT 
          fecha_armado AS fecha,
          COUNT(*) AS cantidad
        FROM armado_real
        GROUP BY fecha
      ),
      acumulado_planificado AS (
        SELECT 
          f.fecha,
          COALESCE(SUM(p.cantidad) OVER (ORDER BY f.fecha), 0) AS total_planificado
        FROM fechas f
        LEFT JOIN planificado p ON f.fecha = p.fecha
      ),
      acumulado_armado AS (
        SELECT 
          f.fecha,
          COALESCE(SUM(a.cantidad) OVER (ORDER BY f.fecha), 0) AS total_armado
        FROM fechas f
        LEFT JOIN armado_real_diario a ON f.fecha = a.fecha
      )
      SELECT 
        p.fecha,
        p.total_planificado,
        a.total_armado,
        ROUND(
          CASE WHEN p.total_planificado = 0 THEN 0
          ELSE a.total_armado * 100.0 / p.total_planificado END,
          2
        ) AS porcentaje_avance
      FROM acumulado_planificado p
      JOIN acumulado_armado a ON p.fecha = a.fecha
      ORDER BY p.fecha;
    `;
    const result = await pool.query(query);
    res.status(200).json({
      nombre: 'Indicador 16 - Evolución del armado de cajas (Planificado vs Armado real)',
      evolucion_diaria: result.rows
    });
  } catch (error) {
    console.error('Error al obtener Indicador 16:', error);
    res.status(500).json({ error: 'Error del servidor en Indicador 16' });
  }
};

const Indicador_17 = async (req, res) => {
  try {
    const query = `
      WITH base AS (
        SELECT
          td.nombre_departamento,
          vcam.ae_unico
        FROM marco_area.vw_ca_aes_6mpios vcam
        JOIN logistica.tabla_departamento td
          ON LOWER(TRIM(td.nombre_departamento)) = LOWER(TRIM(vcam.depto))
        JOIN logistica.tabla_municipio tm
          ON LOWER(TRIM(tm.nombre_municipio)) = LOWER(TRIM(vcam.mpio))
          AND tm.id_departamento = td.id_departamento
        WHERE vcam.ae_unico IS NOT NULL
      ),
      movimientos AS (
        SELECT 
          rec.codigo_unico_ae,
          SUM(CASE WHEN rec.estado_caratula = 'ENVIO' THEN 1 ELSE 0 END) AS total_envios,
          COUNT(DISTINCT CASE WHEN rec.estado_caratula = 'RECEPCION' AND u.id_rol = 3 THEN rec.codigo_unico_ae END) AS total_recepciones,
          COUNT(
            DISTINCT CASE
              WHEN rec.estado_caratula = 'RECEPCION'
                AND u.id_rol = 4
                AND (
                  SELECT COUNT(*)
                  FROM logistica.recepcion_envio_caratulas sub
                  JOIN logistica.tabla_usuarios usub ON sub.id_usuario = usub.id_usuario
                  WHERE sub.codigo_unico_ae = rec.codigo_unico_ae
                    AND usub.id_rol = 4
                    AND sub.estado_caratula = 'RECEPCION'
                    AND sub.fecha_de_creacion <= rec.fecha_de_creacion
                ) = 2
              THEN rec.codigo_unico_ae
            END
          ) AS total_retorno
        FROM logistica.recepcion_envio_caratulas rec
        LEFT JOIN logistica.tabla_usuarios u 
          ON rec.id_usuario = u.id_usuario
        WHERE rec.codigo_unico_ae IS NOT NULL
        GROUP BY rec.codigo_unico_ae
      ),
      cajas_retorno AS (
        SELECT rec.codigo_unico_ag
        FROM logistica.recepcion_envio_caratulas rec
        JOIN logistica.tabla_usuarios u 
          ON u.id_usuario = rec.id_usuario
        WHERE rec.estado_caratula = 'RECEPCION'
          AND u.id_rol = 4
          AND rec.codigo_unico_ag IS NOT NULL
        GROUP BY rec.codigo_unico_ag
        HAVING COUNT(*) = 2
      ),
      bolsas_armadas AS (
        SELECT
          dpto.nombre_departamento,
          COUNT(DISTINCT ic.codigo_unico) AS bolsas_armadas
        FROM logistica.tabla_item_contenedor ic
        JOIN logistica.tabla_contenedor c ON ic.id_contenedor = c.id_contenedor
        JOIN logistica.tabla_departamento dpto ON ic.id_departamento = dpto.id_departamento
        WHERE c.nombre_contenedor = 'BOLSA'
          AND ic.estado = 'ARMADO'
        GROUP BY dpto.nombre_departamento
      )
      SELECT
        b.nombre_departamento,
        COUNT(DISTINCT b.ae_unico) AS bolsas_planificadas,
        COUNT(DISTINCT CASE WHEN m.total_envios > 0 THEN b.ae_unico END) AS bolsas_enviadas,
        COUNT(DISTINCT CASE WHEN m.total_recepciones > 0 THEN b.ae_unico END) AS bolsas_recepcionadas,
        
        -- 🔹 Retorno directo o heredado de su caja madre (que tenga 2 recepciones)
        COUNT(
          DISTINCT CASE 
            WHEN m.total_retorno >= 1
              OR EXISTS (
                SELECT 1
                FROM cajas_retorno cr
                WHERE b.ae_unico LIKE cr.codigo_unico_ag || '%'
              )
            THEN b.ae_unico
          END
        ) AS bolsas_retorno,
        COALESCE(ca.bolsas_armadas, 0) AS bolsas_armadas
      FROM base b
      LEFT JOIN movimientos m ON m.codigo_unico_ae = b.ae_unico
      LEFT JOIN bolsas_armadas ca ON ca.nombre_departamento = b.nombre_departamento
      GROUP BY b.nombre_departamento, ca.bolsas_armadas
      ORDER BY b.nombre_departamento;
    `;
    const result = await pool.query(query);
    let total_planificadas = 0,
        total_armadas = 0,
        total_enviadas = 0,
        total_recepcionadas = 0,
        total_retorno = 0;
    const detalle_ae = result.rows.map(dep => {
      const planificadas = parseInt(dep.bolsas_planificadas, 10);
      const armadas = parseInt(dep.bolsas_armadas, 10);
      const enviadas = parseInt(dep.bolsas_enviadas, 10);
      const recepcionadas = parseInt(dep.bolsas_recepcionadas, 10);
      const retorno = parseInt(dep.bolsas_retorno, 10);
      total_planificadas += planificadas;
      total_armadas += armadas;
      total_enviadas += enviadas;
      total_recepcionadas += recepcionadas;
      total_retorno += retorno;
      return {
        ...dep,
        porcentaje_armadas: planificadas ? +(armadas / planificadas * 100).toFixed(2) : 0,
        porcentaje_enviadas: planificadas ? +(enviadas / planificadas * 100).toFixed(2) : 0,
        porcentaje_recepcionadas: planificadas ? +(recepcionadas / planificadas * 100).toFixed(2) : 0,
        porcentaje_retorno: planificadas ? +(retorno / planificadas * 100).toFixed(2) : 0,
        bolsas_pendientes_armar: planificadas - armadas,
        bolsas_pendientes_enviar: planificadas - enviadas,
        bolsas_pendientes_recepcionar: planificadas - recepcionadas,
        bolsas_pendientes_retorno: planificadas - retorno
      };
    });
    const totales_ae = {
      bolsas_planificadas: total_planificadas,
      bolsas_armadas: total_armadas,
      bolsas_enviadas: total_enviadas,
      bolsas_recepcionadas: total_recepcionadas,
      bolsas_retorno: total_retorno,
      porcentaje_armadas: total_planificadas ? +(total_armadas / total_planificadas * 100).toFixed(2) : 0,
      porcentaje_enviadas: total_planificadas ? +(total_enviadas / total_planificadas * 100).toFixed(2) : 0,
      porcentaje_recepcionadas: total_planificadas ? +(total_recepcionadas / total_planificadas * 100).toFixed(2) : 0,
      porcentaje_retorno: total_planificadas ? +(total_retorno / total_planificadas * 100).toFixed(2) : 0,
      bolsas_pendientes_armar: total_planificadas - total_armadas,
      bolsas_pendientes_enviar: total_planificadas - total_enviadas,
      bolsas_pendientes_recepcionar: total_planificadas - total_recepcionadas,
      bolsas_pendientes_retorno: total_planificadas - total_retorno
    };
    res.status(200).json({
      nombre: 'Indicador 17 - Bolsas por departamento',
      detalle_departamental_ae: detalle_ae,
      totales_ae
    });
  } catch (error) {
    console.error('Error al obtener Indicador 17:', error);
    res.status(500).json({ error: 'Error del servidor en Indicador 17' });
  }
};

const Indicador_18 = async (req, res) => {
  try {
    const query = `
      WITH base AS (
        SELECT
          td.nombre_departamento,
          vcam.ag_unico
        FROM marco_area.vw_ca_aes_6mpios vcam
        JOIN logistica.tabla_departamento td
          ON LOWER(TRIM(td.nombre_departamento)) = LOWER(TRIM(vcam.depto))
        JOIN logistica.tabla_municipio tm
          ON LOWER(TRIM(tm.nombre_municipio)) = LOWER(TRIM(vcam.mpio))
          AND tm.id_departamento = td.id_departamento
        WHERE vcam.ag_unico IS NOT NULL
      ),
      cajas_armadas AS (
        SELECT
          dpto.nombre_departamento,
          COUNT(DISTINCT ic.codigo_unico) AS cajas_armadas
        FROM logistica.tabla_item_contenedor ic
        JOIN logistica.tabla_contenedor c ON ic.id_contenedor = c.id_contenedor
        JOIN logistica.tabla_departamento dpto ON ic.id_departamento = dpto.id_departamento
        WHERE c.nombre_contenedor = 'CAJA'
          AND ic.estado = 'ARMADO'
        GROUP BY dpto.nombre_departamento
      )
      SELECT
        b.nombre_departamento,
        COUNT(DISTINCT b.ag_unico) AS cajas_planificadas,
        COALESCE(ca.cajas_armadas, 0) AS cajas_armadas
      FROM base b
      LEFT JOIN cajas_armadas ca ON ca.nombre_departamento = b.nombre_departamento
      GROUP BY b.nombre_departamento, ca.cajas_armadas
      ORDER BY b.nombre_departamento;
    `;
    
    const result = await pool.query(query);
    let total_planificadas = 0;
    let total_armadas = 0;

    const detalle = result.rows.map(dep => {
      const planificadas = parseInt(dep.cajas_planificadas, 10);
      const armadas = parseInt(dep.cajas_armadas, 10);
      const pendientes = planificadas - armadas;
      total_planificadas += planificadas;
      total_armadas += armadas;

      const porcentaje_armadas = planificadas > 0 ? parseFloat(((armadas / planificadas) * 100).toFixed(2)) : 0;
      const porcentaje_pendientes = 100 - porcentaje_armadas;

      return {
        nombre_departamento: dep.nombre_departamento,
        cajas_planificadas: planificadas,
        cajas_armadas: armadas,
        cajas_pendientes: pendientes,
        porcentaje_armadas,
        porcentaje_pendientes // <-- nuevo campo
      };
    });

    const porcentaje_armadas_totales = total_planificadas > 0 ? parseFloat(((total_armadas / total_planificadas) * 100).toFixed(2)) : 0;
    const porcentaje_pendientes_totales = 100 - porcentaje_armadas_totales;

    const totales = {
      cajas_planificadas: total_planificadas,
      cajas_armadas: total_armadas,
      cajas_pendientes: total_planificadas - total_armadas,
      porcentaje_armadas: porcentaje_armadas_totales,
      porcentaje_pendientes: porcentaje_pendientes_totales // <-- agregado
    };

    res.status(200).json({
      nombre: 'Porcentaje de Cajas Armadas',
      detalle_departamental: detalle,
      totales
    });
  } catch (error) {
    console.error('Error al obtener Indicador 18:', error);
    res.status(500).json({ error: 'Error del servidor en Indicador 18' });
  }
};


const Indicador_19 = async (req, res) => {
  try {
    const query = `
      WITH base AS (
        SELECT
          td.nombre_departamento,
          vcam.ag_unico
        FROM marco_area.vw_ca_aes_6mpios vcam
        JOIN logistica.tabla_departamento td
          ON LOWER(TRIM(td.nombre_departamento)) = LOWER(TRIM(vcam.depto))
        JOIN logistica.tabla_municipio tm
          ON LOWER(TRIM(tm.nombre_municipio)) = LOWER(TRIM(vcam.mpio))
          AND tm.id_departamento = td.id_departamento
        WHERE vcam.ag_unico IS NOT NULL
      ),
      movimientos AS (º1d
        SELECT 
          rec.codigo_unico_ag,
          SUM(CASE WHEN rec.estado_caratula = 'ENVIO' THEN 1 ELSE 0 END) AS total_envios,
          COUNT(DISTINCT CASE WHEN rec.estado_caratula = 'RECEPCION' AND u.id_rol = 2 THEN rec.codigo_unico_ag END) AS total_recepciones
        FROM logistica.recepcion_envio_caratulas rec
        LEFT JOIN logistica.tabla_usuarios u 
          ON rec.id_usuario = u.id_usuario
        WHERE rec.codigo_unico_ag IS NOT NULL
        GROUP BY rec.codigo_unico_ag
      )
      SELECT
        b.nombre_departamento,
        COUNT(DISTINCT b.ag_unico) AS cajas_planificadas,
        COUNT(DISTINCT CASE WHEN m.total_envios > 0 THEN b.ag_unico END) AS cajas_enviadas,
        COUNT(DISTINCT CASE WHEN m.total_recepciones > 0 THEN b.ag_unico END) AS cajas_recepcionadas
      FROM base b
      LEFT JOIN movimientos m ON m.codigo_unico_ag = b.ag_unico
      GROUP BY b.nombre_departamento
      ORDER BY b.nombre_departamento;
    `;
    const result = await pool.query(query);
    let total_planificadas = 0;
    let total_enviadas = 0;
    let total_recepcionadas = 0;
    const detalle = result.rows.map(dep => {
      const planificadas = parseInt(dep.cajas_planificadas, 10);
      const enviadas = parseInt(dep.cajas_enviadas, 10);
      const recepcionadas = parseInt(dep.cajas_recepcionadas, 10);
      total_planificadas += planificadas;
      total_enviadas += enviadas;
      total_recepcionadas += recepcionadas;
      return {
        ...dep,
        porcentaje_enviadas: planificadas > 0 ? parseFloat(((enviadas / planificadas) * 100).toFixed(2)) : 0,
        porcentaje_recepcionadas: enviadas > 0 ? parseFloat(((recepcionadas / enviadas) * 100).toFixed(2)) : 0,
        cajas_pendientes_enviar: planificadas - enviadas,
        cajas_pendientes_recepcionar: enviadas - recepcionadas
      };
    });
    const totales = {
      cajas_planificadas: total_planificadas,
      cajas_enviadas: total_enviadas,
      cajas_recepcionadas: total_recepcionadas,
      porcentaje_enviadas: total_planificadas > 0 ? parseFloat(((total_enviadas / total_planificadas) * 100).toFixed(2)) : 0,
      porcentaje_recepcionadas: total_enviadas > 0 ? parseFloat(((total_recepcionadas / total_enviadas) * 100).toFixed(2)) : 0,
      cajas_pendientes_enviar: total_planificadas - total_enviadas,
      cajas_pendientes_recepcionar: total_enviadas - total_recepcionadas
    };
    res.status(200).json({
      nombre: 'Cajas enviadas / recepcionadas',
      detalle_departamental: detalle,
      totales
    });
  } catch (error) {
    console.error('Error al obtener Indicador 19:', error);
    res.status(500).json({ error: 'Error del servidor en Indicador 19' });
  }
};


const Indicador_29 = async (req, res) => {
  try {
    const { id_departamento } = req.query;
    const queryDetalle = `
      SELECT 
        m.nombre_de_material,
        SUM(CASE WHEN es.estado_entrada_salida IN ('REVISION', 'ACEPTADO') THEN es.cantidad_de_materiales ELSE 0 END) AS total_salida,
        SUM(CASE WHEN es.estado_entrada_salida = 'REVISION' THEN es.cantidad_de_materiales ELSE 0 END) AS pendientes_revision,
        MAX(es.fecha_de_creacion) AS fecha_envio,
        MAX(es.fecha_aceptado) AS fecha_recepcion
      FROM logistica.tabla_entrada_salida_de_materiales es
      JOIN logistica.tabla_material m ON es.id_material = m.id_material
      JOIN logistica.tabla_tipo_material tm ON m.id_tipo_de_material = tm.id_tipo_de_material
      WHERE tm.tipo_de_material = 'OPERATIVO DE CAMPO'
        AND es.tipo_de_accion = 'SALIDA_DE_MATERIAL'
        AND es.id_material IN (673,233,672,230,704,231,232,234)
        ${id_departamento ? 'AND es.id_departamento = $1' : ''}
      GROUP BY m.nombre_de_material
      ORDER BY m.nombre_de_material;
    `;
    const resultDetalle = id_departamento
      ? await pool.query(queryDetalle, [id_departamento])
      : await pool.query(queryDetalle);

    let total_envio = 0;
    let total_pendientes = 0;
    const detalle = resultDetalle.rows.map(mat => {
      const envio = parseInt(mat.total_salida, 10);
      const recepcion = parseInt(mat.pendientes_revision, 10);
      const cantidad_recepcionada = envio - recepcion;
      const porcentaje_entregado = envio > 0
        ? parseFloat(((cantidad_recepcionada / envio) * 100).toFixed(2))
        : 0;
      const porcentaje_faltante = parseFloat((100 - porcentaje_entregado).toFixed(2));
      total_envio += envio;
      total_pendientes += recepcion;
      return {
        nombre_material: mat.nombre_de_material,
        envio,
        recepcion,
        cantidad_recepcionada,
        porcentaje_entregado,
        porcentaje_faltante,
        fecha_envio: mat.fecha_envio,
        fecha_recepcion: mat.fecha_recepcion
      };
    });

    const porcentaje_total = total_envio > 0
      ? parseFloat((((total_envio - total_pendientes) / total_envio) * 100).toFixed(2))
      : 0;
    const porcentaje_faltante_total = parseFloat((100 - porcentaje_total).toFixed(2));

    let totales = {
      id_departamento: id_departamento || null,
      departamento: id_departamento ? undefined : 'GENERAL',
      envio_total: total_envio,
      pendientes_total: total_pendientes,
      porcentaje_promedio: porcentaje_total,
      porcentaje_faltante_total
    };

    if (id_departamento) {
      const queryDept = `
        SELECT id_departamento, nombre_departamento
        FROM logistica.tabla_departamento
        WHERE id_departamento = $1
      `;
      const resultDept = await pool.query(queryDept, [id_departamento]);
      if (resultDept.rows.length) {
        totales.departamento = resultDept.rows[0].nombre_departamento;
        totales.id_departamento = resultDept.rows[0].id_departamento;
      }
    }

    const queryDesglose = `
      SELECT 
        d.id_departamento,
        d.nombre_departamento,
        SUM(CASE WHEN es.estado_entrada_salida IN ('REVISION', 'ACEPTADO') THEN es.cantidad_de_materiales ELSE 0 END) AS total_salida,
        SUM(CASE WHEN es.estado_entrada_salida = 'REVISION' THEN es.cantidad_de_materiales ELSE 0 END) AS pendientes_revision
      FROM logistica.tabla_entrada_salida_de_materiales es
      JOIN logistica.tabla_departamento d ON es.id_departamento = d.id_departamento
      JOIN logistica.tabla_material m ON es.id_material = m.id_material
      JOIN logistica.tabla_tipo_material tm ON m.id_tipo_de_material = tm.id_tipo_de_material
      WHERE tm.tipo_de_material = 'OPERATIVO DE CAMPO'
        AND es.tipo_de_accion = 'SALIDA_DE_MATERIAL'
        AND es.id_material IN (231,230,672,673,233)
        ${id_departamento ? 'AND d.id_departamento = $1' : ''}
      GROUP BY d.id_departamento, d.nombre_departamento
      ORDER BY d.nombre_departamento;
    `;
    const resultDesglose = id_departamento
      ? await pool.query(queryDesglose, [id_departamento])
      : await pool.query(queryDesglose);

    const desgloseDepartamentos = resultDesglose.rows.map(dep => {
      const envio = parseInt(dep.total_salida, 10);
      const recepcion = parseInt(dep.pendientes_revision, 10);
      const porcentaje_entregado = envio > 0
        ? parseFloat((((envio - recepcion) / envio) * 100).toFixed(2))
        : 0;
      const porcentaje_faltante = parseFloat((100 - porcentaje_entregado).toFixed(2));
      return {
        id_departamento: dep.id_departamento,
        departamento: dep.nombre_departamento,
        porcentaje_entregado_general: porcentaje_entregado,
        porcentaje_faltante_general: porcentaje_faltante
      };
    });

    res.status(200).json({
      nombre: 'Envio / Recepcion % Entrega Operativo de Campo',
      detalle,
      totales,
      desglose_departamentos: desgloseDepartamentos.length ? desgloseDepartamentos : undefined
    });
  } catch (error) {
    console.error('Error al obtener Indicador 29:', error);
    res.status(500).json({ error: 'Error del servidor en Indicador 29' });
  }
};


const Indicador_20 = async (req, res) => {
  try {
    const { id_departamento } = req.query;
    const queryDetalle = `
      SELECT 
        m.nombre_de_material,
        SUM(CASE WHEN es.estado_entrada_salida IN ('REVISION', 'ACEPTADO') THEN es.cantidad_de_materiales ELSE 0 END) AS total_salida,
        SUM(CASE WHEN es.estado_entrada_salida = 'REVISION' THEN es.cantidad_de_materiales ELSE 0 END) AS pendientes_revision,
        MAX(es.fecha_de_creacion) AS fecha_envio,
        MAX(es.fecha_aceptado) AS fecha_recepcion
      FROM logistica.tabla_entrada_salida_de_materiales es
      JOIN logistica.tabla_material m ON es.id_material = m.id_material
      JOIN logistica.tabla_tipo_material tm ON m.id_tipo_de_material = tm.id_tipo_de_material
      WHERE tm.tipo_de_material = 'OPERATIVO DE CAMPO'
        AND es.tipo_de_accion = 'SALIDA_DE_MATERIAL'
        AND es.id_material NOT IN (673,233,672,230,704,231,232,234)
        ${id_departamento ? 'AND es.id_departamento = $1' : ''}
      GROUP BY m.nombre_de_material
      ORDER BY m.nombre_de_material;
    `;
    const resultDetalle = id_departamento
      ? await pool.query(queryDetalle, [id_departamento])
      : await pool.query(queryDetalle);

    let total_envio = 0;
    let total_pendientes = 0;
    const detalle = resultDetalle.rows.map(mat => {
      const envio = parseInt(mat.total_salida, 10);
      const recepcion = parseInt(mat.pendientes_revision, 10);
      const cantidad_recepcionada = envio - recepcion;
      const porcentaje_entregado = envio > 0
        ? parseFloat(((cantidad_recepcionada / envio) * 100).toFixed(2))
        : 0;
      const porcentaje_faltante = parseFloat((100 - porcentaje_entregado).toFixed(2));
      total_envio += envio;
      total_pendientes += recepcion;
      return {
        nombre_material: mat.nombre_de_material,
        envio,
        recepcion,
        cantidad_recepcionada,
        porcentaje_entregado,
        porcentaje_faltante,
        fecha_envio: mat.fecha_envio,
        fecha_recepcion: mat.fecha_recepcion
      };
    });

    const porcentaje_total = total_envio > 0
      ? parseFloat((((total_envio - total_pendientes) / total_envio) * 100).toFixed(2))
      : 0;
    const porcentaje_faltante_total = parseFloat((100 - porcentaje_total).toFixed(2));

    let totales = {
      id_departamento: id_departamento || null,
      departamento: id_departamento ? undefined : 'GENERAL',
      envio_total: total_envio,
      pendientes_total: total_pendientes,
      porcentaje_promedio: porcentaje_total,
      porcentaje_faltante_total
    };

    if (id_departamento) {
      const queryDept = `
        SELECT id_departamento, nombre_departamento
        FROM logistica.tabla_departamento
        WHERE id_departamento = $1
      `;
      const resultDept = await pool.query(queryDept, [id_departamento]);
      if (resultDept.rows.length) {
        totales.departamento = resultDept.rows[0].nombre_departamento;
        totales.id_departamento = resultDept.rows[0].id_departamento;
      }
    }

    const queryDesglose = `
      SELECT 
        d.id_departamento,
        d.nombre_departamento,
        SUM(CASE WHEN es.estado_entrada_salida IN ('REVISION', 'ACEPTADO') THEN es.cantidad_de_materiales ELSE 0 END) AS total_salida,
        SUM(CASE WHEN es.estado_entrada_salida = 'REVISION' THEN es.cantidad_de_materiales ELSE 0 END) AS pendientes_revision
      FROM logistica.tabla_entrada_salida_de_materiales es
      JOIN logistica.tabla_departamento d ON es.id_departamento = d.id_departamento
      JOIN logistica.tabla_material m ON es.id_material = m.id_material
      JOIN logistica.tabla_tipo_material tm ON m.id_tipo_de_material = tm.id_tipo_de_material
      WHERE tm.tipo_de_material = 'OPERATIVO DE CAMPO'
        AND es.tipo_de_accion = 'SALIDA_DE_MATERIAL'
        AND es.id_material NOT IN (231,230,672,673)
        ${id_departamento ? 'AND d.id_departamento = $1' : ''}
      GROUP BY d.id_departamento, d.nombre_departamento
      ORDER BY d.nombre_departamento;
    `;
    const resultDesglose = id_departamento
      ? await pool.query(queryDesglose, [id_departamento])
      : await pool.query(queryDesglose);

    const desgloseDepartamentos = resultDesglose.rows.map(dep => {
      const envio = parseInt(dep.total_salida, 10);
      const recepcion = parseInt(dep.pendientes_revision, 10);
      const porcentaje_entregado = envio > 0
        ? parseFloat((((envio - recepcion) / envio) * 100).toFixed(2))
        : 0;
      const porcentaje_faltante = parseFloat((100 - porcentaje_entregado).toFixed(2));
      return {
        id_departamento: dep.id_departamento,
        departamento: dep.nombre_departamento,
        porcentaje_entregado_general: porcentaje_entregado,
        porcentaje_faltante_general: porcentaje_faltante
      };
    });

    res.status(200).json({
      nombre: 'Envio / Recepcion % Entrega Operativo de Campo',
      detalle,
      totales,
      desglose_departamentos: desgloseDepartamentos.length ? desgloseDepartamentos : undefined
    });
  } catch (error) {
    console.error('Error al obtener Indicador 20:', error);
    res.status(500).json({ error: 'Error del servidor en Indicador 20' });
  }
};



const Indicador_21 = async (req, res) => {
  try {
    const { id_departamento } = req.query;
    const queryDetalle = `
      SELECT 
        m.nombre_de_material,
        SUM(CASE WHEN es.estado_entrada_salida IN ('REVISION', 'ACEPTADO') THEN es.cantidad_de_materiales ELSE 0 END) AS total_salida,
        SUM(CASE WHEN es.estado_entrada_salida = 'REVISION' THEN es.cantidad_de_materiales ELSE 0 END) AS pendientes_revision,
        MAX(es.fecha_de_creacion) AS fecha_envio,
        MAX(es.fecha_aceptado) AS fecha_recepcion
      FROM logistica.tabla_entrada_salida_de_materiales es
      JOIN logistica.tabla_material m ON es.id_material = m.id_material
      JOIN logistica.tabla_tipo_material tm ON m.id_tipo_de_material = tm.id_tipo_de_material
      WHERE tm.tipo_de_material = 'CAPACITACION'
        AND es.tipo_de_accion = 'SALIDA_DE_MATERIAL'
        ${id_departamento ? 'AND es.id_departamento = $1' : ''}
      GROUP BY m.nombre_de_material
      ORDER BY m.nombre_de_material;
    `;
    const resultDetalle = id_departamento
      ? await pool.query(queryDetalle, [id_departamento])
      : await pool.query(queryDetalle);
    let total_envio = 0;
    let total_pendientes = 0;
    const detalle = resultDetalle.rows.map(mat => {
    const envio = parseInt(mat.total_salida, 10);
    const recepcion = parseInt(mat.pendientes_revision, 10);
    const cantidad_recepcionada = envio - recepcion;
    const porcentaje_entregado = envio > 0
      ? parseFloat(((cantidad_recepcionada / envio) * 100).toFixed(2))
      : 0;
    const porcentaje_faltante = parseFloat((100 - porcentaje_entregado).toFixed(2));
    total_envio += envio;
    total_pendientes += recepcion;
        return {
          nombre_material: mat.nombre_de_material,
          envio,
          recepcion,
          cantidad_recepcionada,
          porcentaje_entregado,
          porcentaje_faltante,
          fecha_envio: mat.fecha_envio,
          fecha_recepcion: mat.fecha_recepcion
        };
      });
    const porcentaje_total = total_envio > 0
      ? parseFloat((((total_envio - total_pendientes) / total_envio) * 100).toFixed(2))
      : 0;
    const porcentaje_faltante_total = parseFloat((100 - porcentaje_total).toFixed(2));
    let totales = {
      id_departamento: id_departamento || null,
      departamento: id_departamento ? undefined : 'GENERAL',
      envio_total: total_envio,
      pendientes_total: total_pendientes,
      porcentaje_promedio: porcentaje_total,
      porcentaje_faltante_total
    };
    if (id_departamento) {
      const queryDept = `
        SELECT id_departamento, nombre_departamento
        FROM logistica.tabla_departamento
        WHERE id_departamento = $1
      `;
      const resultDept = await pool.query(queryDept, [id_departamento]);
      if (resultDept.rows.length) {
        totales.departamento = resultDept.rows[0].nombre_departamento;
        totales.id_departamento = resultDept.rows[0].id_departamento;
      }
    }
    const queryDesglose = `
      SELECT 
        d.id_departamento,
        d.nombre_departamento,
        SUM(CASE WHEN es.estado_entrada_salida IN ('REVISION', 'ACEPTADO') THEN es.cantidad_de_materiales ELSE 0 END) AS total_salida,
        SUM(CASE WHEN es.estado_entrada_salida = 'REVISION' THEN es.cantidad_de_materiales ELSE 0 END) AS pendientes_revision
      FROM logistica.tabla_entrada_salida_de_materiales es
      JOIN logistica.tabla_departamento d ON es.id_departamento = d.id_departamento
      JOIN logistica.tabla_material m ON es.id_material = m.id_material
      JOIN logistica.tabla_tipo_material tm ON m.id_tipo_de_material = tm.id_tipo_de_material
      WHERE tm.tipo_de_material = 'CAPACITACION'
        AND es.tipo_de_accion = 'SALIDA_DE_MATERIAL'
        ${id_departamento ? 'AND d.id_departamento = $1' : ''}
      GROUP BY d.id_departamento, d.nombre_departamento
      ORDER BY d.nombre_departamento;
    `;
    const resultDesglose = id_departamento
      ? await pool.query(queryDesglose, [id_departamento])
      : await pool.query(queryDesglose);
    const desgloseDepartamentos = resultDesglose.rows.map(dep => {
      const envio = parseInt(dep.total_salida, 10);
      const recepcion = parseInt(dep.pendientes_revision, 10);
      const porcentaje_entregado = envio > 0
        ? parseFloat((((envio - recepcion) / envio) * 100).toFixed(2))
        : 0;
      const porcentaje_faltante = parseFloat((100 - porcentaje_entregado).toFixed(2));
      return {
        id_departamento: dep.id_departamento,
        departamento: dep.nombre_departamento,
        porcentaje_entregado_general: porcentaje_entregado,
        porcentaje_faltante_general: porcentaje_faltante
      };
    });
    res.status(200).json({
      nombre: 'Envio / Recepcion % Entrega Material de Capacitacion',
      detalle,
      totales,
      desglose_departamentos: desgloseDepartamentos.length ? desgloseDepartamentos : undefined
    });
  } catch (error) {
    console.error('Error al obtener Indicador 21:', error);
    res.status(500).json({ error: 'Error del servidor en Indicador 21' });
  }
};

const Indicador_22 = async (req, res) => {
  try {
    const { id_departamento } = req.query;
    const queryDetalle = `
      SELECT 
        m.nombre_de_material,
        SUM(CASE WHEN es.estado_entrada_salida IN ('REVISION', 'ACEPTADO') THEN es.cantidad_de_materiales ELSE 0 END) AS total_salida,
        SUM(CASE WHEN es.estado_entrada_salida = 'REVISION' THEN es.cantidad_de_materiales ELSE 0 END) AS pendientes_revision,
        MAX(es.fecha_de_creacion) AS fecha_envio,
        MAX(es.fecha_aceptado) AS fecha_recepcion
      FROM logistica.tabla_entrada_salida_de_materiales es
      JOIN logistica.tabla_material m ON es.id_material = m.id_material
      JOIN logistica.tabla_tipo_material tm ON m.id_tipo_de_material = tm.id_tipo_de_material
      WHERE tm.tipo_de_material = 'TABLETAS'
        AND es.tipo_de_accion = 'SALIDA_DE_MATERIAL'
        ${id_departamento ? 'AND es.id_departamento = $1' : ''}
      GROUP BY m.nombre_de_material
      ORDER BY m.nombre_de_material;
    `;
    const resultDetalle = id_departamento
      ? await pool.query(queryDetalle, [id_departamento])
      : await pool.query(queryDetalle);
    let total_envio = 0;
    let total_pendientes = 0;
    const detalle = resultDetalle.rows.map(mat => {
    const envio = parseInt(mat.total_salida, 10);
    const recepcion = parseInt(mat.pendientes_revision, 10);
    const cantidad_recepcionada = envio - recepcion;
    const porcentaje_entregado = envio > 0
      ? parseFloat(((cantidad_recepcionada / envio) * 100).toFixed(2))
      : 0;
    const porcentaje_faltante = parseFloat((100 - porcentaje_entregado).toFixed(2));
    total_envio += envio;
    total_pendientes += recepcion;
        return {
          nombre_material: mat.nombre_de_material,
          envio,
          recepcion,
          cantidad_recepcionada,
          porcentaje_entregado,
          porcentaje_faltante,
          fecha_envio: mat.fecha_envio,
          fecha_recepcion: mat.fecha_recepcion
        };
      });
    const porcentaje_total = total_envio > 0
      ? parseFloat((((total_envio - total_pendientes) / total_envio) * 100).toFixed(2))
      : 0;
    const porcentaje_faltante_total = parseFloat((100 - porcentaje_total).toFixed(2));
    let totales = {
      id_departamento: id_departamento || null,
      departamento: id_departamento ? undefined : 'GENERAL',
      envio_total: total_envio,
      pendientes_total: total_pendientes,
      porcentaje_promedio: porcentaje_total,
      porcentaje_faltante_total
    };
    if (id_departamento) {
      const queryDept = `
        SELECT id_departamento, nombre_departamento
        FROM logistica.tabla_departamento
        WHERE id_departamento = $1
      `;
      const resultDept = await pool.query(queryDept, [id_departamento]);
      if (resultDept.rows.length) {
        totales.departamento = resultDept.rows[0].nombre_departamento;
        totales.id_departamento = resultDept.rows[0].id_departamento;
      }
    }
    const queryDesglose = `
      SELECT 
        d.id_departamento,
        d.nombre_departamento,
        SUM(CASE WHEN es.estado_entrada_salida IN ('REVISION', 'ACEPTADO') THEN es.cantidad_de_materiales ELSE 0 END) AS total_salida,
        SUM(CASE WHEN es.estado_entrada_salida = 'REVISION' THEN es.cantidad_de_materiales ELSE 0 END) AS pendientes_revision
      FROM logistica.tabla_entrada_salida_de_materiales es
      JOIN logistica.tabla_departamento d ON es.id_departamento = d.id_departamento
      JOIN logistica.tabla_material m ON es.id_material = m.id_material
      JOIN logistica.tabla_tipo_material tm ON m.id_tipo_de_material = tm.id_tipo_de_material
      WHERE tm.tipo_de_material = 'TABLETAS'
        AND es.tipo_de_accion = 'SALIDA_DE_MATERIAL'
        ${id_departamento ? 'AND d.id_departamento = $1' : ''}
      GROUP BY d.id_departamento, d.nombre_departamento
      ORDER BY d.nombre_departamento;
    `;
    const resultDesglose = id_departamento
      ? await pool.query(queryDesglose, [id_departamento])
      : await pool.query(queryDesglose);
    const desgloseDepartamentos = resultDesglose.rows.map(dep => {
      const envio = parseInt(dep.total_salida, 10);
      const recepcion = parseInt(dep.pendientes_revision, 10);
      const porcentaje_entregado = envio > 0
        ? parseFloat((((envio - recepcion) / envio) * 100).toFixed(2))
        : 0;
      const porcentaje_faltante = parseFloat((100 - porcentaje_entregado).toFixed(2));
      return {
        id_departamento: dep.id_departamento,
        departamento: dep.nombre_departamento,
        porcentaje_entregado_general: porcentaje_entregado,
        porcentaje_faltante_general: porcentaje_faltante
      };
    });
    res.status(200).json({
      nombre: 'Envio / Recepcion % Entrega Material de Tabletas',
      detalle,
      totales,
      desglose_departamentos: desgloseDepartamentos.length ? desgloseDepartamentos : undefined
    });
  } catch (error) {
    console.error('Error al obtener Indicador 22:', error);
    res.status(500).json({ error: 'Error del servidor en Indicador 21' });
  }
};

const Indicador_23 = async (req, res) => {
  try {
    const { id_departamento } = req.query;
    const queryDetalle = `
      SELECT 
        m.nombre_de_material,
        SUM(CASE WHEN es.estado_entrada_salida IN ('REVISION', 'ACEPTADO') THEN es.cantidad_de_materiales ELSE 0 END) AS total_salida,
        SUM(CASE WHEN es.estado_entrada_salida = 'REVISION' THEN es.cantidad_de_materiales ELSE 0 END) AS pendientes_revision,
        MAX(es.fecha_de_creacion) AS fecha_envio,
        MAX(es.fecha_aceptado) AS fecha_recepcion
      FROM logistica.tabla_entrada_salida_de_materiales es
      JOIN logistica.tabla_material m ON es.id_material = m.id_material
      JOIN logistica.tabla_tipo_material tm ON m.id_tipo_de_material = tm.id_tipo_de_material
      WHERE tm.tipo_de_material = 'GPS CARTOGRAFIA'
        AND es.tipo_de_accion = 'SALIDA_DE_MATERIAL'
        ${id_departamento ? 'AND es.id_departamento = $1' : ''}
      GROUP BY m.nombre_de_material
      ORDER BY m.nombre_de_material;
    `;
    const resultDetalle = id_departamento
      ? await pool.query(queryDetalle, [id_departamento])
      : await pool.query(queryDetalle);
    let total_envio = 0;
    let total_pendientes = 0;
    const detalle = resultDetalle.rows.map(mat => {
    const envio = parseInt(mat.total_salida, 10);
    const recepcion = parseInt(mat.pendientes_revision, 10);
    const cantidad_recepcionada = envio - recepcion;
    const porcentaje_entregado = envio > 0
      ? parseFloat(((cantidad_recepcionada / envio) * 100).toFixed(2))
      : 0;
    const porcentaje_faltante = parseFloat((100 - porcentaje_entregado).toFixed(2));
    total_envio += envio;
    total_pendientes += recepcion;
        return {
          nombre_material: mat.nombre_de_material,
          envio,
          recepcion,
          cantidad_recepcionada,
          porcentaje_entregado,
          porcentaje_faltante,
          fecha_envio: mat.fecha_envio,
          fecha_recepcion: mat.fecha_recepcion
        };
      });
    const porcentaje_total = total_envio > 0
      ? parseFloat((((total_envio - total_pendientes) / total_envio) * 100).toFixed(2))
      : 0;
    const porcentaje_faltante_total = parseFloat((100 - porcentaje_total).toFixed(2));
    let totales = {
      id_departamento: id_departamento || null,
      departamento: id_departamento ? undefined : 'GENERAL',
      envio_total: total_envio,
      pendientes_total: total_pendientes,
      porcentaje_promedio: porcentaje_total,
      porcentaje_faltante_total
    };
    if (id_departamento) {
      const queryDept = `
        SELECT id_departamento, nombre_departamento
        FROM logistica.tabla_departamento
        WHERE id_departamento = $1
      `;
      const resultDept = await pool.query(queryDept, [id_departamento]);
      if (resultDept.rows.length) {
        totales.departamento = resultDept.rows[0].nombre_departamento;
        totales.id_departamento = resultDept.rows[0].id_departamento;
      }
    }
    const queryDesglose = `
      SELECT 
        d.id_departamento,
        d.nombre_departamento,
        SUM(CASE WHEN es.estado_entrada_salida IN ('REVISION', 'ACEPTADO') THEN es.cantidad_de_materiales ELSE 0 END) AS total_salida,
        SUM(CASE WHEN es.estado_entrada_salida = 'REVISION' THEN es.cantidad_de_materiales ELSE 0 END) AS pendientes_revision
      FROM logistica.tabla_entrada_salida_de_materiales es
      JOIN logistica.tabla_departamento d ON es.id_departamento = d.id_departamento
      JOIN logistica.tabla_material m ON es.id_material = m.id_material
      JOIN logistica.tabla_tipo_material tm ON m.id_tipo_de_material = tm.id_tipo_de_material
      WHERE tm.tipo_de_material = 'GPS CARTOGRAFIA'
        AND es.tipo_de_accion = 'SALIDA_DE_MATERIAL'
        ${id_departamento ? 'AND d.id_departamento = $1' : ''}
      GROUP BY d.id_departamento, d.nombre_departamento
      ORDER BY d.nombre_departamento;
    `;
    const resultDesglose = id_departamento
      ? await pool.query(queryDesglose, [id_departamento])
      : await pool.query(queryDesglose);
    const desgloseDepartamentos = resultDesglose.rows.map(dep => {
      const envio = parseInt(dep.total_salida, 10);
      const recepcion = parseInt(dep.pendientes_revision, 10);
      const porcentaje_entregado = envio > 0
        ? parseFloat((((envio - recepcion) / envio) * 100).toFixed(2))
        : 0;
      const porcentaje_faltante = parseFloat((100 - porcentaje_entregado).toFixed(2));
      return {
        id_departamento: dep.id_departamento,
        departamento: dep.nombre_departamento,
        porcentaje_entregado_general: porcentaje_entregado,
        porcentaje_faltante_general: porcentaje_faltante
      };
    });
    res.status(200).json({
      nombre: 'Envio / Recepcion % Entrega Material GPS',
      detalle,
      totales,
      desglose_departamentos: desgloseDepartamentos.length ? desgloseDepartamentos : undefined
    });
  } catch (error) {
    console.error('Error al obtener Indicador 23:', error);
    res.status(500).json({ error: 'Error del servidor en Indicador 21' });
  }
};

const Indicador_24 = async (req, res) => {
  try {
    const { id_departamento } = req.query;
    const queryDetalle = `
      SELECT 
        m.nombre_de_material,
        SUM(CASE WHEN es.estado_entrada_salida IN ('REVISION', 'ACEPTADO') THEN es.cantidad_de_materiales ELSE 0 END) AS total_salida,
        SUM(CASE WHEN es.estado_entrada_salida = 'REVISION' THEN es.cantidad_de_materiales ELSE 0 END) AS pendientes_revision,
        MAX(es.fecha_de_creacion) AS fecha_envio,
        MAX(es.fecha_aceptado) AS fecha_recepcion
      FROM logistica.tabla_entrada_salida_de_materiales es
      JOIN logistica.tabla_material m ON es.id_material = m.id_material
      JOIN logistica.tabla_tipo_material tm ON m.id_tipo_de_material = tm.id_tipo_de_material
      WHERE tm.tipo_de_material = 'DIFUSION Y COMUNICACION'
        AND es.tipo_de_accion = 'SALIDA_DE_MATERIAL'
        ${id_departamento ? 'AND es.id_departamento = $1' : ''}
      GROUP BY m.nombre_de_material
      ORDER BY m.nombre_de_material;
    `;
    const resultDetalle = id_departamento
      ? await pool.query(queryDetalle, [id_departamento])
      : await pool.query(queryDetalle);
    let total_envio = 0;
    let total_pendientes = 0;
    const detalle = resultDetalle.rows.map(mat => {
    const envio = parseInt(mat.total_salida, 10);
    const recepcion = parseInt(mat.pendientes_revision, 10);
    const cantidad_recepcionada = envio - recepcion;
    const porcentaje_entregado = envio > 0
      ? parseFloat(((cantidad_recepcionada / envio) * 100).toFixed(2))
      : 0;
    const porcentaje_faltante = parseFloat((100 - porcentaje_entregado).toFixed(2));
    total_envio += envio;
    total_pendientes += recepcion;
        return {
          nombre_material: mat.nombre_de_material,
          envio,
          recepcion,
          cantidad_recepcionada,
          porcentaje_entregado,
          porcentaje_faltante,
          fecha_envio: mat.fecha_envio,
          fecha_recepcion: mat.fecha_recepcion
        };
      });
    const porcentaje_total = total_envio > 0
      ? parseFloat((((total_envio - total_pendientes) / total_envio) * 100).toFixed(2))
      : 0;
    const porcentaje_faltante_total = parseFloat((100 - porcentaje_total).toFixed(2));
    let totales = {
      id_departamento: id_departamento || null,
      departamento: id_departamento ? undefined : 'GENERAL',
      envio_total: total_envio,
      pendientes_total: total_pendientes,
      porcentaje_promedio: porcentaje_total,
      porcentaje_faltante_total
    };
    if (id_departamento) {
      const queryDept = `
        SELECT id_departamento, nombre_departamento
        FROM logistica.tabla_departamento
        WHERE id_departamento = $1
      `;
      const resultDept = await pool.query(queryDept, [id_departamento]);
      if (resultDept.rows.length) {
        totales.departamento = resultDept.rows[0].nombre_departamento;
        totales.id_departamento = resultDept.rows[0].id_departamento;
      }
    }
    const queryDesglose = `
      SELECT 
        d.id_departamento,
        d.nombre_departamento,
        SUM(CASE WHEN es.estado_entrada_salida IN ('REVISION', 'ACEPTADO') THEN es.cantidad_de_materiales ELSE 0 END) AS total_salida,
        SUM(CASE WHEN es.estado_entrada_salida = 'REVISION' THEN es.cantidad_de_materiales ELSE 0 END) AS pendientes_revision
      FROM logistica.tabla_entrada_salida_de_materiales es
      JOIN logistica.tabla_departamento d ON es.id_departamento = d.id_departamento
      JOIN logistica.tabla_material m ON es.id_material = m.id_material
      JOIN logistica.tabla_tipo_material tm ON m.id_tipo_de_material = tm.id_tipo_de_material
      WHERE tm.tipo_de_material = 'DIFUSION Y COMUNICACION'
        AND es.tipo_de_accion = 'SALIDA_DE_MATERIAL'
        ${id_departamento ? 'AND d.id_departamento = $1' : ''}
      GROUP BY d.id_departamento, d.nombre_departamento
      ORDER BY d.nombre_departamento;
    `;
    const resultDesglose = id_departamento
      ? await pool.query(queryDesglose, [id_departamento])
      : await pool.query(queryDesglose);
    const desgloseDepartamentos = resultDesglose.rows.map(dep => {
      const envio = parseInt(dep.total_salida, 10);
      const recepcion = parseInt(dep.pendientes_revision, 10);
      const porcentaje_entregado = envio > 0
        ? parseFloat((((envio - recepcion) / envio) * 100).toFixed(2))
        : 0;
      const porcentaje_faltante = parseFloat((100 - porcentaje_entregado).toFixed(2));
      return {
        id_departamento: dep.id_departamento,
        departamento: dep.nombre_departamento,
        porcentaje_entregado_general: porcentaje_entregado,
        porcentaje_faltante_general: porcentaje_faltante
      };
    });
    res.status(200).json({
      nombre: 'Envio / Recepcion % Entrega Material de Difusion y Comunicacion',
      detalle,
      totales,
      desglose_departamentos: desgloseDepartamentos.length ? desgloseDepartamentos : undefined
    });
  } catch (error) {
    console.error('Error al obtener Indicador 24:', error);
    res.status(500).json({ error: 'Error del servidor en Indicador 21' });
  }
};

const Indicador_25 = async (req, res) => {
  try {
    const { id_departamento } = req.query;
    const queryDetalle = `
      SELECT 
        m.nombre_de_material,
        SUM(CASE WHEN es.estado_entrada_salida IN ('REVISION', 'ACEPTADO') THEN es.cantidad_de_materiales ELSE 0 END) AS total_salida,
        SUM(CASE WHEN es.estado_entrada_salida = 'REVISION' THEN es.cantidad_de_materiales ELSE 0 END) AS pendientes_revision,
        MAX(es.fecha_de_creacion) AS fecha_envio,
        MAX(es.fecha_aceptado) AS fecha_recepcion
      FROM logistica.tabla_entrada_salida_de_materiales es
      JOIN logistica.tabla_material m ON es.id_material = m.id_material
      JOIN logistica.tabla_tipo_material tm ON m.id_tipo_de_material = tm.id_tipo_de_material
      WHERE tm.tipo_de_material = 'LOGISTICA'
        AND es.tipo_de_accion = 'SALIDA_DE_MATERIAL'
        ${id_departamento ? 'AND es.id_departamento = $1' : ''}
      GROUP BY m.nombre_de_material
      ORDER BY m.nombre_de_material;
    `;
    const resultDetalle = id_departamento
      ? await pool.query(queryDetalle, [id_departamento])
      : await pool.query(queryDetalle);
    let total_envio = 0;
    let total_pendientes = 0;
    const detalle = resultDetalle.rows.map(mat => {
      const envio = parseInt(mat.total_salida, 10);
      const recepcion = parseInt(mat.pendientes_revision, 10);
      const cantidad_recepcionada = envio - recepcion;
      const porcentaje_entregado = envio > 0
        ? parseFloat(((cantidad_recepcionada / envio) * 100).toFixed(2))
        : 0;
      const porcentaje_faltante = parseFloat((100 - porcentaje_entregado).toFixed(2));
      total_envio += envio;
      total_pendientes += recepcion;
      return {
        nombre_material: mat.nombre_de_material,
        envio,
        recepcion,
        cantidad_recepcionada,
        porcentaje_entregado,
        porcentaje_faltante,
        fecha_envio: mat.fecha_envio,
        fecha_recepcion: mat.fecha_recepcion
      };
    });
    const porcentaje_total = total_envio > 0
      ? parseFloat((((total_envio - total_pendientes) / total_envio) * 100).toFixed(2))
      : 0;
    const porcentaje_faltante_total = parseFloat((100 - porcentaje_total).toFixed(2));
    let totales = {
      id_departamento: id_departamento || null,
      departamento: id_departamento ? undefined : 'GENERAL',
      envio_total: total_envio,
      pendientes_total: total_pendientes,
      porcentaje_promedio: porcentaje_total,
      porcentaje_faltante_total
    };
    if (id_departamento) {
      const queryDept = `
        SELECT id_departamento, nombre_departamento
        FROM logistica.tabla_departamento
        WHERE id_departamento = $1
      `;
      const resultDept = await pool.query(queryDept, [id_departamento]);
      if (resultDept.rows.length) {
        totales.departamento = resultDept.rows[0].nombre_departamento === 'La Paz'
          ? 'Almacen Nacional'
          : resultDept.rows[0].nombre_departamento;
        totales.id_departamento = resultDept.rows[0].id_departamento;
      }
    }
    const queryDesglose = `
      SELECT 
        d.id_departamento,
        d.nombre_departamento,
        SUM(CASE WHEN es.estado_entrada_salida IN ('REVISION', 'ACEPTADO') THEN es.cantidad_de_materiales ELSE 0 END) AS total_salida,
        SUM(CASE WHEN es.estado_entrada_salida = 'REVISION' THEN es.cantidad_de_materiales ELSE 0 END) AS pendientes_revision
      FROM logistica.tabla_entrada_salida_de_materiales es
      JOIN logistica.tabla_departamento d ON es.id_departamento = d.id_departamento
      JOIN logistica.tabla_material m ON es.id_material = m.id_material
      JOIN logistica.tabla_tipo_material tm ON m.id_tipo_de_material = tm.id_tipo_de_material
      WHERE tm.tipo_de_material = 'LOGISTICA'
        AND es.tipo_de_accion = 'SALIDA_DE_MATERIAL'
        ${id_departamento ? 'AND d.id_departamento = $1' : ''}
      GROUP BY d.id_departamento, d.nombre_departamento
      ORDER BY d.nombre_departamento;
    `;
    const resultDesglose = id_departamento
      ? await pool.query(queryDesglose, [id_departamento])
      : await pool.query(queryDesglose);
    const desgloseDepartamentos = resultDesglose.rows.map(dep => {
      const envio = parseInt(dep.total_salida, 10);
      const recepcion = parseInt(dep.pendientes_revision, 10);
      const porcentaje_entregado = envio > 0
        ? parseFloat((((envio - recepcion) / envio) * 100).toFixed(2))
        : 0;
      const porcentaje_faltante = parseFloat((100 - porcentaje_entregado).toFixed(2));
      return {
        id_departamento: dep.id_departamento,
        departamento: dep.nombre_departamento === 'La Paz'
          ? 'Almacen Nacional'
          : dep.nombre_departamento,
        porcentaje_entregado_general: porcentaje_entregado,
        porcentaje_faltante_general: porcentaje_faltante
      };
    });
    res.status(200).json({
      nombre: 'Envio / Recepcion % Entrega Material Logistico',
      detalle,
      totales,
      desglose_departamentos: desgloseDepartamentos.length ? desgloseDepartamentos : undefined
    });
  } catch (error) {
    console.error('Error al obtener Indicador 25:', error);
    res.status(500).json({ error: 'Error del servidor en Indicador 25' });
  }
};

const Indicador_26 = async (req, res) => {
  try {
    const { id_departamento } = req.query;
    const queryDetalle = `
      SELECT 
        m.nombre_de_material,
        SUM(CASE WHEN es.estado_entrada_salida IN ('REVISION', 'ACEPTADO') THEN es.cantidad_de_materiales ELSE 0 END) AS total_salida,
        SUM(CASE WHEN es.estado_entrada_salida = 'REVISION' THEN es.cantidad_de_materiales ELSE 0 END) AS pendientes_revision,
        MAX(es.fecha_de_creacion) AS fecha_envio,
        MAX(es.fecha_aceptado) AS fecha_recepcion
      FROM logistica.tabla_entrada_salida_de_materiales es
      JOIN logistica.tabla_material m ON es.id_material = m.id_material
      JOIN logistica.tabla_tipo_material tm ON m.id_tipo_de_material = tm.id_tipo_de_material
      WHERE tm.tipo_de_material = 'CARTOGRAFIA'
        AND es.tipo_de_accion = 'SALIDA_DE_MATERIAL'
        ${id_departamento ? 'AND es.id_departamento = $1' : ''}
      GROUP BY m.nombre_de_material
      ORDER BY m.nombre_de_material;
    `;
    const resultDetalle = id_departamento
      ? await pool.query(queryDetalle, [id_departamento])
      : await pool.query(queryDetalle);
    let total_envio = 0;
    let total_pendientes = 0;
    const detalle = resultDetalle.rows.map(mat => {
    const envio = parseInt(mat.total_salida, 10);
    const recepcion = parseInt(mat.pendientes_revision, 10);
    const cantidad_recepcionada = envio - recepcion;
    const porcentaje_entregado = envio > 0
      ? parseFloat(((cantidad_recepcionada / envio) * 100).toFixed(2))
      : 0;
    const porcentaje_faltante = parseFloat((100 - porcentaje_entregado).toFixed(2));
    total_envio += envio;
    total_pendientes += recepcion;
        return {
          nombre_material: mat.nombre_de_material,
          envio,
          recepcion,
          cantidad_recepcionada,
          porcentaje_entregado,
          porcentaje_faltante,
          fecha_envio: mat.fecha_envio,
          fecha_recepcion: mat.fecha_recepcion
        };
      });
    const porcentaje_total = total_envio > 0
      ? parseFloat((((total_envio - total_pendientes) / total_envio) * 100).toFixed(2))
      : 0;
    const porcentaje_faltante_total = parseFloat((100 - porcentaje_total).toFixed(2));
    let totales = {
      id_departamento: id_departamento || null,
      departamento: id_departamento ? undefined : 'GENERAL',
      envio_total: total_envio,
      pendientes_total: total_pendientes,
      porcentaje_promedio: porcentaje_total,
      porcentaje_faltante_total
    };
    if (id_departamento) {
      const queryDept = `
        SELECT id_departamento, nombre_departamento
        FROM logistica.tabla_departamento
        WHERE id_departamento = $1
      `;
      const resultDept = await pool.query(queryDept, [id_departamento]);
      if (resultDept.rows.length) {
        totales.departamento = resultDept.rows[0].nombre_departamento;
        totales.id_departamento = resultDept.rows[0].id_departamento;
      }
    }
    const queryDesglose = `
      SELECT 
        d.id_departamento,
        d.nombre_departamento,
        SUM(CASE WHEN es.estado_entrada_salida IN ('REVISION', 'ACEPTADO') THEN es.cantidad_de_materiales ELSE 0 END) AS total_salida,
        SUM(CASE WHEN es.estado_entrada_salida = 'REVISION' THEN es.cantidad_de_materiales ELSE 0 END) AS pendientes_revision
      FROM logistica.tabla_entrada_salida_de_materiales es
      JOIN logistica.tabla_departamento d ON es.id_departamento = d.id_departamento
      JOIN logistica.tabla_material m ON es.id_material = m.id_material
      JOIN logistica.tabla_tipo_material tm ON m.id_tipo_de_material = tm.id_tipo_de_material
      WHERE tm.tipo_de_material = 'CARTOGRAFIA'
        AND es.tipo_de_accion = 'SALIDA_DE_MATERIAL'
        ${id_departamento ? 'AND d.id_departamento = $1' : ''}
      GROUP BY d.id_departamento, d.nombre_departamento
      ORDER BY d.nombre_departamento;
    `;
    const resultDesglose = id_departamento
      ? await pool.query(queryDesglose, [id_departamento])
      : await pool.query(queryDesglose);
    const desgloseDepartamentos = resultDesglose.rows.map(dep => {
      const envio = parseInt(dep.total_salida, 10);
      const recepcion = parseInt(dep.pendientes_revision, 10);
      const porcentaje_entregado = envio > 0
        ? parseFloat((((envio - recepcion) / envio) * 100).toFixed(2))
        : 0;
      const porcentaje_faltante = parseFloat((100 - porcentaje_entregado).toFixed(2));
      return {
        id_departamento: dep.id_departamento,
        departamento: dep.nombre_departamento,
        porcentaje_entregado_general: porcentaje_entregado,
        porcentaje_faltante_general: porcentaje_faltante
      };
    });
    res.status(200).json({
      nombre: 'Envio / Recepcion % Entrega Material de Cartografia',
      detalle,
      totales,
      desglose_departamentos: desgloseDepartamentos.length ? desgloseDepartamentos : undefined
    });
  } catch (error) {
    console.error('Error al obtener Indicador 26:', error);
    res.status(500).json({ error: 'Error del servidor en Indicador 21' });
  }
};

const Indicador_27 = async (req, res) => {
  try {
    const { id_departamento } = req.query;
    const queryDetalle = `
      SELECT 
        m.nombre_de_material,
        SUM(CASE WHEN es.estado_entrada_salida IN ('REVISION', 'ACEPTADO') THEN es.cantidad_de_materiales ELSE 0 END) AS total_salida,
        SUM(CASE WHEN es.estado_entrada_salida = 'REVISION' THEN es.cantidad_de_materiales ELSE 0 END) AS pendientes_revision,
        MAX(es.fecha_de_creacion) AS fecha_envio,
        MAX(es.fecha_aceptado) AS fecha_recepcion
      FROM logistica.tabla_entrada_salida_de_materiales es
      JOIN logistica.tabla_material m ON es.id_material = m.id_material
      JOIN logistica.tabla_tipo_material tm ON m.id_tipo_de_material = tm.id_tipo_de_material
      WHERE tm.tipo_de_material = 'INFORMATICA'
        AND es.tipo_de_accion = 'SALIDA_DE_MATERIAL'
        ${id_departamento ? 'AND es.id_departamento = $1' : ''}
      GROUP BY m.nombre_de_material
      ORDER BY m.nombre_de_material;
    `;
    const resultDetalle = id_departamento
      ? await pool.query(queryDetalle, [id_departamento])
      : await pool.query(queryDetalle);
    let total_envio = 0;
    let total_pendientes = 0;
    const detalle = resultDetalle.rows.map(mat => {
    const envio = parseInt(mat.total_salida, 10);
    const recepcion = parseInt(mat.pendientes_revision, 10);
    const cantidad_recepcionada = envio - recepcion;
    const porcentaje_entregado = envio > 0
      ? parseFloat(((cantidad_recepcionada / envio) * 100).toFixed(2))
      : 0;
    const porcentaje_faltante = parseFloat((100 - porcentaje_entregado).toFixed(2));
    total_envio += envio;
    total_pendientes += recepcion;
        return {
          nombre_material: mat.nombre_de_material,
          envio,
          recepcion,
          cantidad_recepcionada,
          porcentaje_entregado,
          porcentaje_faltante,
          fecha_envio: mat.fecha_envio,
          fecha_recepcion: mat.fecha_recepcion
        };
      });
    const porcentaje_total = total_envio > 0
      ? parseFloat((((total_envio - total_pendientes) / total_envio) * 100).toFixed(2))
      : 0;
    const porcentaje_faltante_total = parseFloat((100 - porcentaje_total).toFixed(2));
    let totales = {
      id_departamento: id_departamento || null,
      departamento: id_departamento ? undefined : 'GENERAL',
      envio_total: total_envio,
      pendientes_total: total_pendientes,
      porcentaje_promedio: porcentaje_total,
      porcentaje_faltante_total
    };
    if (id_departamento) {
      const queryDept = `
        SELECT id_departamento, nombre_departamento
        FROM logistica.tabla_departamento
        WHERE id_departamento = $1
      `;
      const resultDept = await pool.query(queryDept, [id_departamento]);
      if (resultDept.rows.length) {
        totales.departamento = resultDept.rows[0].nombre_departamento;
        totales.id_departamento = resultDept.rows[0].id_departamento;
      }
    }
    const queryDesglose = `
      SELECT 
        d.id_departamento,
        d.nombre_departamento,
        SUM(CASE WHEN es.estado_entrada_salida IN ('REVISION', 'ACEPTADO') THEN es.cantidad_de_materiales ELSE 0 END) AS total_salida,
        SUM(CASE WHEN es.estado_entrada_salida = 'REVISION' THEN es.cantidad_de_materiales ELSE 0 END) AS pendientes_revision
      FROM logistica.tabla_entrada_salida_de_materiales es
      JOIN logistica.tabla_departamento d ON es.id_departamento = d.id_departamento
      JOIN logistica.tabla_material m ON es.id_material = m.id_material
      JOIN logistica.tabla_tipo_material tm ON m.id_tipo_de_material = tm.id_tipo_de_material
      WHERE tm.tipo_de_material = 'INFORMATICA'
        AND es.tipo_de_accion = 'SALIDA_DE_MATERIAL'
        ${id_departamento ? 'AND d.id_departamento = $1' : ''}
      GROUP BY d.id_departamento, d.nombre_departamento
      ORDER BY d.nombre_departamento;
    `;
    const resultDesglose = id_departamento
      ? await pool.query(queryDesglose, [id_departamento])
      : await pool.query(queryDesglose);
    const desgloseDepartamentos = resultDesglose.rows.map(dep => {
      const envio = parseInt(dep.total_salida, 10);
      const recepcion = parseInt(dep.pendientes_revision, 10);
      const porcentaje_entregado = envio > 0
        ? parseFloat((((envio - recepcion) / envio) * 100).toFixed(2))
        : 0;
      const porcentaje_faltante = parseFloat((100 - porcentaje_entregado).toFixed(2));
      return {
        id_departamento: dep.id_departamento,
        departamento: dep.nombre_departamento,
        porcentaje_entregado_general: porcentaje_entregado,
        porcentaje_faltante_general: porcentaje_faltante
      };
    });
    res.status(200).json({
      nombre: 'Envio / Recepcion % Entrega Material de Informatica',
      detalle,
      totales,
      desglose_departamentos: desgloseDepartamentos.length ? desgloseDepartamentos : undefined
    });
  } catch (error) {
    console.error('Error al obtener Indicador 27:', error);
    res.status(500).json({ error: 'Error del servidor en Indicador 21' });
  }
};

const Indicador_28 = async (req, res) => {
  try {
    const { id_departamento } = req.query;
    const queryDetalle = `
      SELECT 
        m.nombre_de_material,
        SUM(CASE WHEN es.estado_entrada_salida IN ('REVISION', 'ACEPTADO') THEN es.cantidad_de_materiales ELSE 0 END) AS total_salida,
        SUM(CASE WHEN es.estado_entrada_salida = 'REVISION' THEN es.cantidad_de_materiales ELSE 0 END) AS pendientes_revision,
        MAX(es.fecha_de_creacion) AS fecha_envio,
        MAX(es.fecha_aceptado) AS fecha_recepcion
      FROM logistica.tabla_entrada_salida_de_materiales es
      JOIN logistica.tabla_material m ON es.id_material = m.id_material
      JOIN logistica.tabla_tipo_material tm ON m.id_tipo_de_material = tm.id_tipo_de_material
      WHERE tm.tipo_de_material = 'TEMATICA'
        AND es.tipo_de_accion = 'SALIDA_DE_MATERIAL'
        ${id_departamento ? 'AND es.id_departamento = $1' : ''}
      GROUP BY m.nombre_de_material
      ORDER BY m.nombre_de_material;
    `;
    const resultDetalle = id_departamento
      ? await pool.query(queryDetalle, [id_departamento])
      : await pool.query(queryDetalle);
    let total_envio = 0;
    let total_pendientes = 0;
    const detalle = resultDetalle.rows.map(mat => {
    const envio = parseInt(mat.total_salida, 10);
    const recepcion = parseInt(mat.pendientes_revision, 10);
    const cantidad_recepcionada = envio - recepcion;
    const porcentaje_entregado = envio > 0
      ? parseFloat(((cantidad_recepcionada / envio) * 100).toFixed(2))
      : 0;
    const porcentaje_faltante = parseFloat((100 - porcentaje_entregado).toFixed(2));
    total_envio += envio;
    total_pendientes += recepcion;
        return {
          nombre_material: mat.nombre_de_material,
          envio,
          recepcion,
          cantidad_recepcionada,
          porcentaje_entregado,
          porcentaje_faltante,
          fecha_envio: mat.fecha_envio,
          fecha_recepcion: mat.fecha_recepcion
        };
      });
    const porcentaje_total = total_envio > 0
      ? parseFloat((((total_envio - total_pendientes) / total_envio) * 100).toFixed(2))
      : 0;
    const porcentaje_faltante_total = parseFloat((100 - porcentaje_total).toFixed(2));
    let totales = {
      id_departamento: id_departamento || null,
      departamento: id_departamento ? undefined : 'GENERAL',
      envio_total: total_envio,
      pendientes_total: total_pendientes,
      porcentaje_promedio: porcentaje_total,
      porcentaje_faltante_total
    };
    if (id_departamento) {
      const queryDept = `
        SELECT id_departamento, nombre_departamento
        FROM logistica.tabla_departamento
        WHERE id_departamento = $1
      `;
      const resultDept = await pool.query(queryDept, [id_departamento]);
      if (resultDept.rows.length) {
        totales.departamento = resultDept.rows[0].nombre_departamento;
        totales.id_departamento = resultDept.rows[0].id_departamento;
      }
    }
    const queryDesglose = `
      SELECT 
        d.id_departamento,
        d.nombre_departamento,
        SUM(CASE WHEN es.estado_entrada_salida IN ('REVISION', 'ACEPTADO') THEN es.cantidad_de_materiales ELSE 0 END) AS total_salida,
        SUM(CASE WHEN es.estado_entrada_salida = 'REVISION' THEN es.cantidad_de_materiales ELSE 0 END) AS pendientes_revision
      FROM logistica.tabla_entrada_salida_de_materiales es
      JOIN logistica.tabla_departamento d ON es.id_departamento = d.id_departamento
      JOIN logistica.tabla_material m ON es.id_material = m.id_material
      JOIN logistica.tabla_tipo_material tm ON m.id_tipo_de_material = tm.id_tipo_de_material
      WHERE tm.tipo_de_material = 'TEMATICA'
        AND es.tipo_de_accion = 'SALIDA_DE_MATERIAL'
        ${id_departamento ? 'AND d.id_departamento = $1' : ''}
      GROUP BY d.id_departamento, d.nombre_departamento
      ORDER BY d.nombre_departamento;
    `;
    const resultDesglose = id_departamento
      ? await pool.query(queryDesglose, [id_departamento])
      : await pool.query(queryDesglose);
    const desgloseDepartamentos = resultDesglose.rows.map(dep => {
      const envio = parseInt(dep.total_salida, 10);
      const recepcion = parseInt(dep.pendientes_revision, 10);
      const porcentaje_entregado = envio > 0
        ? parseFloat((((envio - recepcion) / envio) * 100).toFixed(2))
        : 0;
      const porcentaje_faltante = parseFloat((100 - porcentaje_entregado).toFixed(2));
      return {
        id_departamento: dep.id_departamento,
        departamento: dep.nombre_departamento,
        porcentaje_entregado_general: porcentaje_entregado,
        porcentaje_faltante_general: porcentaje_faltante
      };
    });
    res.status(200).json({
      nombre: 'Envio / Recepcion % Entrega Material de Tematica',
      detalle,
      totales,
      desglose_departamentos: desgloseDepartamentos.length ? desgloseDepartamentos : undefined
    });
  } catch (error) {
    console.error('Error al obtener Indicador 28:', error);
    res.status(500).json({ error: 'Error del servidor en Indicador 21' });
  }
};

const Indicador_30 = async (req, res) => {
  try {
    const { departamento, municipio } = req.query;
    const query = `
      SELECT 
        fecha,
        fecha_fin,
        hora_inicio,
        hora_fin,
        departamento,
        municipio,
        cantidad_planificada,
        cantidad_armada,
        bolsas_planificadas,
        bolsas_armadas,
        observacion,
        accion,
        creado_en
      FROM logistica.tabla_planificacion_armado
      ${departamento ? 'WHERE departamento = $1' : ''}
      ${departamento && municipio ? 'AND municipio = $2' : municipio ? 'WHERE municipio = $1' : ''}
      ORDER BY fecha ASC, departamento, municipio;
    `;
    let result;
    if (departamento && municipio) {
      result = await pool.query(query, [departamento, municipio]);
    } else if (departamento) {
      result = await pool.query(query, [departamento]);
    } else if (municipio) {
      result = await pool.query(query, [municipio]);
    } else {
      result = await pool.query(query);
    }
    const datos = result.rows.map(row => {
      const cantidad_planificada = parseInt(row.cantidad_planificada, 10) || 0;
      const cantidad_armada = parseInt(row.cantidad_armada, 10) || 0;
      const bolsas_planificadas = parseInt(row.bolsas_planificadas, 10) || 0;
      const bolsas_armadas = parseInt(row.bolsas_armadas, 10) || 0;
      const porcentaje_armado = cantidad_planificada > 0
        ? parseFloat(((cantidad_armada / cantidad_planificada) * 100).toFixed(2))
        : 0;
      const porcentaje_bolsas_armadas = bolsas_planificadas > 0
        ? parseFloat(((bolsas_armadas / bolsas_planificadas) * 100).toFixed(2))
        : 0;
      return {
        fecha: row.fecha,
        fecha_fin: row.fecha_fin,
        hora_inicio: row.hora_inicio,
        hora_fin: row.hora_fin,
        departamento: row.departamento,
        municipio: row.municipio,
        cantidad_planificada,
        cantidad_armada,
        porcentaje_armado,
        bolsas_planificadas,
        bolsas_armadas,
        porcentaje_bolsas_armadas,
        observacion: row.observacion,
        accion: row.accion,
        creado_en: row.creado_en
      };
    });
    res.status(200).json({
      nombre: 'Planificación Armado - Indicador 30',
      datos
    });
  } catch (error) {
    console.error('Error al obtener Indicador 30:', error);
    res.status(500).json({ error: 'Error del servidor en Indicador 30' });
  }
};

const Indicador_31 = async (req, res) => {
  try {
    const agPlanificadosQuery = `
      SELECT
        td.nombre_departamento,
        COUNT(DISTINCT vcam.ag_unico) AS cajas_planificadas,
        ARRAY_AGG(DISTINCT vcam.ag_unico) AS codigos_planificados
      FROM marco_area.vw_ca_aes_6mpios vcam
      JOIN logistica.tabla_departamento td
        ON LOWER(TRIM(td.nombre_departamento)) = LOWER(TRIM(vcam.depto))
      JOIN logistica.tabla_municipio tm
        ON LOWER(TRIM(tm.nombre_municipio)) = LOWER(TRIM(vcam.mpio))
        AND tm.id_departamento = td.id_departamento
      WHERE vcam.ag_unico IS NOT NULL
      GROUP BY td.nombre_departamento
      ORDER BY td.nombre_departamento;
    `;
    const agPlanificadosResult = await pool.query(agPlanificadosQuery);
    const planificadosMap = new Map();
    agPlanificadosResult.rows.forEach(row => {
      planificadosMap.set(row.nombre_departamento, {
        total: parseInt(row.cajas_planificadas),
        codigos: row.codigos_planificados
      });
    });
    const recepcionadasQuery = `
      SELECT DISTINCT ON (rec.codigo_unico_ag)
        td.nombre_departamento,
        rec.codigo_unico_ag
      FROM logistica.recepcion_envio_caratulas rec
      INNER JOIN logistica.tabla_usuarios u
        ON rec.id_usuario = u.id_usuario
      JOIN marco_area.vw_ca_aes_6mpios vcam
        ON rec.codigo_unico_ag = vcam.ag_unico
      JOIN logistica.tabla_departamento td
        ON LOWER(TRIM(td.nombre_departamento)) = LOWER(TRIM(vcam.depto))
      JOIN logistica.tabla_municipio tm
        ON LOWER(TRIM(tm.nombre_municipio)) = LOWER(TRIM(vcam.mpio))
        AND tm.id_departamento = td.id_departamento
      WHERE rec.estado_caratula = 'RECEPCION'
        AND u.id_rol = 5
      ORDER BY rec.codigo_unico_ag, rec.fecha_de_creacion;
    `;
    const recepcionResult = await pool.query(recepcionadasQuery);
    const recepcionMap = new Map();
    recepcionResult.rows.forEach(row => {
      if (!recepcionMap.has(row.nombre_departamento)) {
        recepcionMap.set(row.nombre_departamento, []);
      }
      recepcionMap.get(row.nombre_departamento).push(row.codigo_unico_ag);
    });
    const departamentos = [...new Set([...planificadosMap.keys(), ...recepcionMap.keys()])];
    const detalle_departamental = departamentos.map(depto => {
      const planData = planificadosMap.get(depto) || { total: 0, codigos: [] };
      const planificadas = planData.total;
      const codigosPlanificados = planData.codigos;
      const recepcionadasArr = recepcionMap.get(depto) || [];
      const noRecepcionadasArr = codigosPlanificados.filter(c => !recepcionadasArr.includes(c));
      const cajasRecepcionadas = recepcionadasArr.length;
      const cajasPendientes = noRecepcionadasArr.length;
      const porcentaje = planificadas > 0
        ? Math.min(100, parseFloat(((cajasRecepcionadas / planificadas) * 100).toFixed(2)))
        : 0;
      return {
        nombre_departamento: depto,
        cajas_planificadas: planificadas,
        cajas_recepcionadas: cajasRecepcionadas,
        cajas_pendientes: cajasPendientes,
        porcentaje_avance: porcentaje,
        recepcionadas: recepcionadasArr,
        no_recepcionadas: noRecepcionadasArr
      };
    });
    const total_planificadas = detalle_departamental.reduce((sum, d) => sum + d.cajas_planificadas, 0);
    const total_recepcionadas = detalle_departamental.reduce((sum, d) => sum + d.cajas_recepcionadas, 0);
    const total_pendientes = Math.max(0, total_planificadas - total_recepcionadas);
    const porcentaje_total = total_planificadas > 0
      ? Math.min(100, parseFloat(((total_recepcionadas / total_planificadas) * 100).toFixed(2)))
      : 0;
    res.json({
      resumen: {
        nombre: "% Cajas Recepcionadas",
        cajas_planificadas: total_planificadas,
        cajas_recepcionadas: total_recepcionadas,
        cajas_pendientes: total_pendientes,
        porcentaje_avance: porcentaje_total
      },
      detalle_departamental
    });
  } catch (error) {
    console.error('Error en Indicador 31 :', error);
    res.status(500).json({ error: 'Error en el servidor al obtener Indicador 6' });
  }
};

const Indicador_32 = async (req, res) => {
  try {
    const agPlanificadosQuery = `
      SELECT
        td.nombre_departamento,
        COUNT(DISTINCT vcam.ag_unico) AS cajas_planificadas,
        ARRAY_AGG(DISTINCT vcam.ag_unico) AS codigos_planificados
      FROM marco_area.vw_ca_aes_6mpios vcam
      JOIN logistica.tabla_departamento td
        ON LOWER(TRIM(td.nombre_departamento)) = LOWER(TRIM(vcam.depto))
      JOIN logistica.tabla_municipio tm
        ON LOWER(TRIM(tm.nombre_municipio)) = LOWER(TRIM(vcam.mpio))
        AND tm.id_departamento = td.id_departamento
      WHERE vcam.ag_unico IS NOT NULL
      GROUP BY td.nombre_departamento
      ORDER BY td.nombre_departamento;
    `;
    const agPlanificadosResult = await pool.query(agPlanificadosQuery);
    const planificadosMap = new Map();
    agPlanificadosResult.rows.forEach(row => {
      planificadosMap.set(row.nombre_departamento, {
        total: parseInt(row.cajas_planificadas),
        codigos: row.codigos_planificados
      });
    });
    const recepcionadasQuery = `
      SELECT DISTINCT ON (rec.codigo_unico_co)
        td.nombre_departamento,
        rec.codigo_unico_co
      FROM logistica.recepcion_envio_caratulas rec
      INNER JOIN logistica.tabla_usuarios u
        ON rec.id_usuario = u.id_usuario
      JOIN marco_area.vw_ca_aes_6mpios vcam
        ON rec.codigo_unico_co = vcam.ag_unico
      JOIN logistica.tabla_departamento td
        ON LOWER(TRIM(td.nombre_departamento)) = LOWER(TRIM(vcam.depto))
      JOIN logistica.tabla_municipio tm
        ON LOWER(TRIM(tm.nombre_municipio)) = LOWER(TRIM(vcam.mpio))
        AND tm.id_departamento = td.id_departamento
      WHERE rec.estado_caratula = 'RECEPCION'
        AND u.id_rol = 6
      ORDER BY rec.codigo_unico_co, rec.fecha_de_creacion;
    `;
    const recepcionResult = await pool.query(recepcionadasQuery);
    const recepcionMap = new Map();
    recepcionResult.rows.forEach(row => {
      if (!recepcionMap.has(row.nombre_departamento)) {
        recepcionMap.set(row.nombre_departamento, []);
      }
      recepcionMap.get(row.nombre_departamento).push(row.codigo_unico_co);
    });
    const departamentos = [...new Set([...planificadosMap.keys(), ...recepcionMap.keys()])];
    const detalle_departamental = departamentos.map(depto => {
      const planData = planificadosMap.get(depto) || { total: 0, codigos: [] };
      const planificadas = planData.total;
      const codigosPlanificados = planData.codigos;
      const recepcionadasArr = recepcionMap.get(depto) || [];
      const noRecepcionadasArr = codigosPlanificados.filter(c => !recepcionadasArr.includes(c));
      const cajasRecepcionadas = recepcionadasArr.length;
      const cajasPendientes = noRecepcionadasArr.length;
      const porcentaje = planificadas > 0
        ? Math.min(100, parseFloat(((cajasRecepcionadas / planificadas) * 100).toFixed(2)))
        : 0;
      return {
        nombre_departamento: depto,
        cajas_planificadas: planificadas,
        cajas_recepcionadas: cajasRecepcionadas,
        cajas_pendientes: cajasPendientes,
        porcentaje_avance: porcentaje,
        recepcionadas: recepcionadasArr,
        no_recepcionadas: noRecepcionadasArr
      };
    });
    const total_planificadas = detalle_departamental.reduce((sum, d) => sum + d.cajas_planificadas, 0);
    const total_recepcionadas = detalle_departamental.reduce((sum, d) => sum + d.cajas_recepcionadas, 0);
    const total_pendientes = Math.max(0, total_planificadas - total_recepcionadas);
    const porcentaje_total = total_planificadas > 0
      ? Math.min(100, parseFloat(((total_recepcionadas / total_planificadas) * 100).toFixed(2)))
      : 0;
    res.json({
      resumen: {
        nombre: "% Cajas Recepcionadas",
        cajas_planificadas: total_planificadas,
        cajas_recepcionadas: total_recepcionadas,
        cajas_pendientes: total_pendientes,
        porcentaje_avance: porcentaje_total
      },
      detalle_departamental
    });
  } catch (error) {
    console.error('Error en Indicador 32 :', error);
    res.status(500).json({ error: 'Error en el servidor al obtener Indicador 6' });
  }
};

const Indicador_33 = async (req, res) => {
  try {
    const agPlanificadosQuery = `
      SELECT
        td.nombre_departamento,
        COUNT(DISTINCT vcam.ag_unico) AS cajas_planificadas,
        ARRAY_AGG(DISTINCT vcam.ag_unico) AS codigos_planificados
      FROM marco_area.vw_ca_aes_6mpios vcam
      JOIN logistica.tabla_departamento td
        ON LOWER(TRIM(td.nombre_departamento)) = LOWER(TRIM(vcam.depto))
      JOIN logistica.tabla_municipio tm
        ON LOWER(TRIM(tm.nombre_municipio)) = LOWER(TRIM(vcam.mpio))
        AND tm.id_departamento = td.id_departamento
      WHERE vcam.ag_unico IS NOT NULL
      GROUP BY td.nombre_departamento
      ORDER BY td.nombre_departamento;
    `;
    const agPlanificadosResult = await pool.query(agPlanificadosQuery);
    const planificadosMap = new Map();
    agPlanificadosResult.rows.forEach(row => {
      planificadosMap.set(row.nombre_departamento, {
        total: parseInt(row.cajas_planificadas),
        codigos: row.codigos_planificados
      });
    });
    const recepcionadasQuery = `
      SELECT DISTINCT ON (rec.codigo_unico_jag)
        td.nombre_departamento,
        rec.codigo_unico_jag
      FROM logistica.recepcion_envio_caratulas rec
      INNER JOIN logistica.tabla_usuarios u
        ON rec.id_usuario = u.id_usuario
      JOIN marco_area.vw_ca_aes_6mpios vcam
        ON rec.codigo_unico_jag = vcam.ag_unico
      JOIN logistica.tabla_departamento td
        ON LOWER(TRIM(td.nombre_departamento)) = LOWER(TRIM(vcam.depto))
      JOIN logistica.tabla_municipio tm
        ON LOWER(TRIM(tm.nombre_municipio)) = LOWER(TRIM(vcam.mpio))
        AND tm.id_departamento = td.id_departamento
      WHERE rec.estado_caratula = 'RECEPCION'
        AND u.id_rol = 6
      ORDER BY rec.codigo_unico_jag, rec.fecha_de_creacion;
    `;
    const recepcionResult = await pool.query(recepcionadasQuery);
    const recepcionMap = new Map();
    recepcionResult.rows.forEach(row => {
      if (!recepcionMap.has(row.nombre_departamento)) {
        recepcionMap.set(row.nombre_departamento, []);
      }
      recepcionMap.get(row.nombre_departamento).push(row.codigo_unico_jag);
    });
    const departamentos = [...new Set([...planificadosMap.keys(), ...recepcionMap.keys()])];
    const detalle_departamental = departamentos.map(depto => {
      const planData = planificadosMap.get(depto) || { total: 0, codigos: [] };
      const planificadas = planData.total;
      const codigosPlanificados = planData.codigos;
      const recepcionadasArr = recepcionMap.get(depto) || [];
      const noRecepcionadasArr = codigosPlanificados.filter(c => !recepcionadasArr.includes(c));
      const cajasRecepcionadas = recepcionadasArr.length;
      const cajasPendientes = noRecepcionadasArr.length;
      const porcentaje = planificadas > 0
        ? Math.min(100, parseFloat(((cajasRecepcionadas / planificadas) * 100).toFixed(2)))
        : 0;
      return {
        nombre_departamento: depto,
        cajas_planificadas: planificadas,
        cajas_recepcionadas: cajasRecepcionadas,
        cajas_pendientes: cajasPendientes,
        porcentaje_avance: porcentaje,
        recepcionadas: recepcionadasArr,
        no_recepcionadas: noRecepcionadasArr
      };
    });
    const total_planificadas = detalle_departamental.reduce((sum, d) => sum + d.cajas_planificadas, 0);
    const total_recepcionadas = detalle_departamental.reduce((sum, d) => sum + d.cajas_recepcionadas, 0);
    const total_pendientes = Math.max(0, total_planificadas - total_recepcionadas);
    const porcentaje_total = total_planificadas > 0
      ? Math.min(100, parseFloat(((total_recepcionadas / total_planificadas) * 100).toFixed(2)))
      : 0;
    res.json({
      resumen: {
        nombre: "% Cajas Recepcionadas",
        cajas_planificadas: total_planificadas,
        cajas_recepcionadas: total_recepcionadas,
        cajas_pendientes: total_pendientes,
        porcentaje_avance: porcentaje_total
      },
      detalle_departamental
    });
  } catch (error) {
    console.error('Error en Indicador 32 :', error);
    res.status(500).json({ error: 'Error en el servidor al obtener Indicador 6' });
  }
};

const obtenerUsuarioPorAG = async (req, res) => {
  try {
    const { codigo_ag } = req.params; 
    const queryCA = `
      SELECT 
        vu.aut_us_nombres || ' ' || COALESCE(vu.aut_us_paterno, '') || ' ' || COALESCE(vu.aut_us_materno, '') AS nombre_completo,
        vu.aut_us_ci,
        vu.aut_us_celular,
        vu.car_sigla,
        vu.car_descripcion
      FROM logistica.vw_usuarios vu
      WHERE vu.ag_unico = $1
        AND vu.car_sigla IN ('JFAA', 'JFAB')
      LIMIT 1;
    `;
    const resultCA = await pool.query(queryCA, [codigo_ag]);
    const queryRecepcion = `
      SELECT DISTINCT ON (u.id_usuario)
          u.id_usuario,
          u.nombres || ' ' || COALESCE(u.ap_paterno, '') || ' ' || COALESCE(u.ap_materno, '') AS nombre_completo,
          u.ci, 
          u.celular,
          r.codigo_unico_ag,
          r.estado_caratula,
          u.cargo_silo,
          r.fecha_de_creacion
      FROM logistica.recepcion_envio_caratulas r
      JOIN logistica.tabla_usuarios u ON u.id_usuario = r.id_usuario
      WHERE r.codigo_unico_ag = $1
        AND r.estado_caratula = 'RECEPCION'
        AND u.id_rol = 6
      ORDER BY u.id_usuario, r.fecha_de_creacion DESC;
    `;
    const resultRecepcion = await pool.query(queryRecepcion, [codigo_ag]);
    const queryMateriales = `
      SELECT 
        ic.id_item,
        ic.nombre_item,
        m.nombre_de_material,
        d.cantidad_de_materiales_enviados_total AS cantidad,
        d.estado_de_los_materiales
      FROM logistica.tabla_item_contenedor ic
      JOIN logistica.tabla_despacho_detalle d ON d.id_item = ic.id_item
      JOIN logistica.tabla_material m ON m.id_material = d.id_material
      WHERE ic.codigo_unico = $1
      ORDER BY ic.id_item, d.id_despacho_detalle;
    `;
    const resultMateriales = await pool.query(queryMateriales, [codigo_ag]);
    const queryHistorial = `
      SELECT 
        r.id_recepcion_envio,
        r.codigo_unico_ag,
        r.estado_caratula,
        COALESCE(r.fecha_hora_recepcion, r.fecha_hora_envio) AS fecha_evento,
        u.id_usuario,
        u.nombres || ' ' || COALESCE(u.ap_paterno, '') || ' ' || COALESCE(u.ap_materno, '') AS nombre_completo,
        u.ci,
        u.celular,
        u.cargo_silo
      FROM logistica.recepcion_envio_caratulas r
      JOIN logistica.tabla_usuarios u ON u.id_usuario = r.id_usuario
      WHERE r.codigo_unico_ag = $1
      ORDER BY fecha_evento ASC; -- el más antiguo primero
    `;
    const resultHistorial = await pool.query(queryHistorial, [codigo_ag]);
    res.json({
      usuarioCA: resultCA.rows.length > 0 ? resultCA.rows[0] : null,
      usuarioRecepcion: resultRecepcion.rows,
      materiales: resultMateriales.rows,
      historial: resultHistorial.rows
    });
  } catch (error) {
    console.error("Error en obtenerUsuarioPorAG:", error);
    res.status(500).json({ error: "Error en el servidor al obtener usuario" });
  }
};

const obtenerUsuarioPorAE = async (req, res) => {
  try {
    const { codigo_ae } = req.params; 
    const queryCA = `
      SELECT 
        vu.aut_us_nombres || ' ' || COALESCE(vu.aut_us_paterno, '') || ' ' || COALESCE(vu.aut_us_materno, '') AS nombre_completo,
        vu.aut_us_ci,
        vu.aut_us_celular,
        vu.car_sigla,
        vu.car_descripcion
      FROM logistica.vw_usuarios vu
      WHERE vu.ae_unico = $1
        AND vu.car_sigla IN ('EMPB', 'EMPD', 'EMPM')
      LIMIT 1;
    `;
    const resultCA = await pool.query(queryCA, [codigo_ae]);
    const queryRecepcion = `
      SELECT DISTINCT ON (u.id_usuario)
          u.id_usuario,
          u.nombres || ' ' || COALESCE(u.ap_paterno, '') || ' ' || COALESCE(u.ap_materno, '') AS nombre_completo,
          u.ci, 
          u.celular,
          r.codigo_unico_ae,
          r.estado_caratula,
          u.cargo_silo,
          r.fecha_de_creacion
      FROM logistica.recepcion_envio_caratulas r
      JOIN logistica.tabla_usuarios u ON u.id_usuario = r.id_usuario
      WHERE r.codigo_unico_ae = $1
        AND r.estado_caratula = 'RECEPCION'
        AND u.id_rol = 3
      ORDER BY u.id_usuario, r.fecha_de_creacion DESC;
    `;
    const resultRecepcion = await pool.query(queryRecepcion, [codigo_ae]);
    const queryMateriales = `
      SELECT 
        ic.id_item,
        ic.nombre_item,
        m.nombre_de_material,
        d.cantidad_de_materiales_enviados_total AS cantidad,
        d.estado_de_los_materiales
      FROM logistica.tabla_item_contenedor ic
      JOIN logistica.tabla_despacho_detalle d ON d.id_item = ic.id_item
      JOIN logistica.tabla_material m ON m.id_material = d.id_material
      WHERE ic.codigo_unico = $1
      ORDER BY ic.id_item, d.id_despacho_detalle;
    `;
    const resultMateriales = await pool.query(queryMateriales, [codigo_ae]);
    const queryHistorial = `
      SELECT 
        r.id_recepcion_envio,
        r.codigo_unico_ae,
        r.estado_caratula,
        COALESCE(r.fecha_hora_recepcion, r.fecha_hora_envio) AS fecha_evento,
        u.id_usuario,
        u.nombres || ' ' || COALESCE(u.ap_paterno, '') || ' ' || COALESCE(u.ap_materno, '') AS nombre_completo,
        u.ci,
        u.celular,
        u.cargo_silo
      FROM logistica.recepcion_envio_caratulas r
      JOIN logistica.tabla_usuarios u ON u.id_usuario = r.id_usuario
      WHERE r.codigo_unico_ae = $1
      ORDER BY fecha_evento ASC; -- el más antiguo primero
    `;
    const resultHistorial = await pool.query(queryHistorial, [codigo_ae]);
    res.json({
      usuarioCA: resultCA.rows.length > 0 ? resultCA.rows[0] : null,
      usuarioRecepcion: resultRecepcion.rows,
      materiales: resultMateriales.rows,
      historial: resultHistorial.rows
    });
  } catch (error) {
    console.error("Error en obtenerUsuarioPorAE:", error);
    res.status(500).json({ error: "Error en el servidor al obtener usuario" });
  }
};

const obtenerUsuarioPorLogNac = async (req, res) => {
  try {
    const { codigo_ag } = req.params; 
    const queryRecepcion = `
      SELECT DISTINCT ON (u.id_usuario)
          u.id_usuario,
          u.nombres || ' ' || COALESCE(u.ap_paterno, '') || ' ' || COALESCE(u.ap_materno, '') AS nombre_completo,
          u.ci, 
          u.celular,
          r.codigo_unico_ag,
          r.estado_caratula,
          u.cargo_silo,
          r.fecha_de_creacion
      FROM logistica.recepcion_envio_caratulas r
      JOIN logistica.tabla_usuarios u ON u.id_usuario = r.id_usuario
      WHERE r.codigo_unico_ag = $1
        AND r.estado_caratula = 'ENVIO'
        AND u.id_rol = 4
      ORDER BY u.id_usuario, r.fecha_de_creacion DESC;
    `;
    const resultRecepcion = await pool.query(queryRecepcion, [codigo_ag]);
    const queryMateriales = `
      SELECT 
        ic.id_item,
        ic.nombre_item,
        m.nombre_de_material,
        d.cantidad_de_materiales_enviados_total AS cantidad,
        d.estado_de_los_materiales
      FROM logistica.tabla_item_contenedor ic
      JOIN logistica.tabla_despacho_detalle d ON d.id_item = ic.id_item
      JOIN logistica.tabla_material m ON m.id_material = d.id_material
      WHERE ic.codigo_unico = $1
      ORDER BY ic.id_item, d.id_despacho_detalle;
    `;
    const resultMateriales = await pool.query(queryMateriales, [codigo_ag]);
    const queryHistorial = `
      SELECT 
        r.id_recepcion_envio,
        r.codigo_unico_ag,
        r.estado_caratula,
        COALESCE(r.fecha_hora_recepcion, r.fecha_hora_envio) AS fecha_evento,
        u.id_usuario,
        u.nombres || ' ' || COALESCE(u.ap_paterno, '') || ' ' || COALESCE(u.ap_materno, '') AS nombre_completo,
        u.ci,
        u.celular,
        u.cargo_silo
      FROM logistica.recepcion_envio_caratulas r
      JOIN logistica.tabla_usuarios u ON u.id_usuario = r.id_usuario
      WHERE r.codigo_unico_ag = $1
      ORDER BY fecha_evento ASC; -- el más antiguo primero
    `;
    const resultHistorial = await pool.query(queryHistorial, [codigo_ag]);
    res.json({
      usuarioRecepcion: resultRecepcion.rows,
      materiales: resultMateriales.rows,
      historial: resultHistorial.rows
    });
  } catch (error) {
    console.error("Error en obtenerUsuarioPorAG:", error);
    res.status(500).json({ error: "Error en el servidor al obtener usuario" });
  }
};

const obtenerUsuarioPorLogDep = async (req, res) => {
  try {
    const { codigo_ag } = req.params; 
    const queryRecepcion = `
      SELECT DISTINCT ON (u.id_usuario)
          u.id_usuario,
          u.nombres || ' ' || COALESCE(u.ap_paterno, '') || ' ' || COALESCE(u.ap_materno, '') AS nombre_completo,
          u.ci, 
          u.celular,
          r.codigo_unico_ag,
          r.estado_caratula,
          u.cargo_silo,
          r.fecha_de_creacion
      FROM logistica.recepcion_envio_caratulas r
      JOIN logistica.tabla_usuarios u ON u.id_usuario = r.id_usuario
      WHERE r.codigo_unico_ag = $1
        AND r.estado_caratula = 'RECEPCION'
        AND u.id_rol = 2
      ORDER BY u.id_usuario, r.fecha_de_creacion DESC;
    `;
    const resultRecepcion = await pool.query(queryRecepcion, [codigo_ag]);
    const queryMateriales = `
      SELECT 
        ic.id_item,
        ic.nombre_item,
        m.nombre_de_material,
        d.cantidad_de_materiales_enviados_total AS cantidad,
        d.estado_de_los_materiales
      FROM logistica.tabla_item_contenedor ic
      JOIN logistica.tabla_despacho_detalle d ON d.id_item = ic.id_item
      JOIN logistica.tabla_material m ON m.id_material = d.id_material
      WHERE ic.codigo_unico = $1
      ORDER BY ic.id_item, d.id_despacho_detalle;
    `;
    const resultMateriales = await pool.query(queryMateriales, [codigo_ag]);
    const queryHistorial = `
      SELECT 
        r.id_recepcion_envio,
        r.codigo_unico_ag,
        r.estado_caratula,
        COALESCE(r.fecha_hora_recepcion, r.fecha_hora_envio) AS fecha_evento,
        u.id_usuario,
        u.nombres || ' ' || COALESCE(u.ap_paterno, '') || ' ' || COALESCE(u.ap_materno, '') AS nombre_completo,
        u.ci,
        u.celular,
        u.cargo_silo
      FROM logistica.recepcion_envio_caratulas r
      JOIN logistica.tabla_usuarios u ON u.id_usuario = r.id_usuario
      WHERE r.codigo_unico_ag = $1
      ORDER BY fecha_evento ASC; -- el más antiguo primero
    `;
    const resultHistorial = await pool.query(queryHistorial, [codigo_ag]);
    res.json({
      usuarioRecepcion: resultRecepcion.rows,
      materiales: resultMateriales.rows,
      historial: resultHistorial.rows
    });
  } catch (error) {
    console.error("Error en obtenerUsuarioPorAG:", error);
    res.status(500).json({ error: "Error en el servidor al obtener usuario" });
  }
};

const obtenerUsuarioPorUtca = async (req, res) => {
  try {
    const { codigo_ag } = req.params; 
    const queryRecepcion = `
      SELECT DISTINCT ON (u.id_usuario)
          u.id_usuario,
          u.nombres || ' ' || COALESCE(u.ap_paterno, '') || ' ' || COALESCE(u.ap_materno, '') AS nombre_completo,
          u.ci, 
          u.celular,
          r.codigo_unico_ag,
          r.estado_caratula,
          u.cargo_silo,
          r.fecha_de_creacion
      FROM logistica.recepcion_envio_caratulas r
      JOIN logistica.tabla_usuarios u ON u.id_usuario = r.id_usuario
      WHERE r.codigo_unico_ag = $1
        AND r.estado_caratula = 'RECEPCION'
        AND u.id_rol = 5
      ORDER BY u.id_usuario, r.fecha_de_creacion DESC;
    `;
    const resultRecepcion = await pool.query(queryRecepcion, [codigo_ag]);
    const queryMateriales = `
      SELECT 
        ic.id_item,
        ic.nombre_item,
        m.nombre_de_material,
        d.cantidad_de_materiales_enviados_total AS cantidad,
        d.estado_de_los_materiales
      FROM logistica.tabla_item_contenedor ic
      JOIN logistica.tabla_despacho_detalle d ON d.id_item = ic.id_item
      JOIN logistica.tabla_material m ON m.id_material = d.id_material
      WHERE ic.codigo_unico = $1
      ORDER BY ic.id_item, d.id_despacho_detalle;
    `;
    const resultMateriales = await pool.query(queryMateriales, [codigo_ag]);
    const queryHistorial = `
      SELECT 
        r.id_recepcion_envio,
        r.codigo_unico_ag,
        r.estado_caratula,
        COALESCE(r.fecha_hora_recepcion, r.fecha_hora_envio) AS fecha_evento,
        u.id_usuario,
        u.nombres || ' ' || COALESCE(u.ap_paterno, '') || ' ' || COALESCE(u.ap_materno, '') AS nombre_completo,
        u.ci,
        u.celular,
        u.cargo_silo
      FROM logistica.recepcion_envio_caratulas r
      JOIN logistica.tabla_usuarios u ON u.id_usuario = r.id_usuario
      WHERE r.codigo_unico_ag = $1
      ORDER BY fecha_evento ASC; -- el más antiguo primero
    `;
    const resultHistorial = await pool.query(queryHistorial, [codigo_ag]);
    res.json({
      usuarioRecepcion: resultRecepcion.rows,
      materiales: resultMateriales.rows,
      historial: resultHistorial.rows
    });
  } catch (error) {
    console.error("Error en obtenerUsuarioPorAG:", error);
    res.status(500).json({ error: "Error en el servidor al obtener usuario" });
  }
};

const obtenerUsuarioPorCO = async (req, res) => {
  try {
    const { codigo_co } = req.params; 
    const queryCA = `
      SELECT 
        vu.aut_us_nombres || ' ' || COALESCE(vu.aut_us_paterno, '') || ' ' || COALESCE(vu.aut_us_materno, '') AS nombre_completo,
        vu.aut_us_ci,
        vu.aut_us_celular,
        vu.car_sigla,
        vu.car_descripcion
      FROM logistica.vw_usuarios vu
      WHERE vu.ag_unico = $1
        AND vu.car_sigla IN ('JFAA', 'JFAB')
      LIMIT 1;
    `;
    const resultCA = await pool.query(queryCA, [codigo_co]);
    const queryRecepcion = `
      SELECT DISTINCT ON (u.id_usuario)
          u.id_usuario,
          u.nombres || ' ' || COALESCE(u.ap_paterno, '') || ' ' || COALESCE(u.ap_materno, '') AS nombre_completo,
          u.ci, 
          u.celular,
          r.codigo_unico_co,
          r.estado_caratula,
          u.cargo_silo,
          r.fecha_de_creacion
      FROM logistica.recepcion_envio_caratulas r
      JOIN logistica.tabla_usuarios u ON u.id_usuario = r.id_usuario
      WHERE r.codigo_unico_co = $1
        AND r.estado_caratula = 'RECEPCION'
        AND u.id_rol = 6
      ORDER BY u.id_usuario, r.fecha_de_creacion DESC;
    `;
    const resultRecepcion = await pool.query(queryRecepcion, [codigo_co]);
    const queryMateriales = `
      SELECT 
        ic.id_item,
        ic.nombre_item,
        m.nombre_de_material,
        d.cantidad_de_materiales_enviados_total AS cantidad,
        d.estado_de_los_materiales
      FROM logistica.tabla_item_contenedor ic
      JOIN logistica.tabla_despacho_detalle d ON d.id_item = ic.id_item
      JOIN logistica.tabla_material m ON m.id_material = d.id_material
      WHERE ic.codigo_unico = $1 || '_CO'
      ORDER BY ic.id_item, d.id_despacho_detalle;
    `;
    const resultMateriales = await pool.query(queryMateriales, [codigo_co]);
    const queryHistorial = `
      SELECT 
        r.id_recepcion_envio,
        r.codigo_unico_co,
        r.estado_caratula,
        COALESCE(r.fecha_hora_recepcion, r.fecha_hora_envio) AS fecha_evento,
        u.id_usuario,
        u.nombres || ' ' || COALESCE(u.ap_paterno, '') || ' ' || COALESCE(u.ap_materno, '') AS nombre_completo,
        u.ci,
        u.celular,
        u.cargo_silo
      FROM logistica.recepcion_envio_caratulas r
      JOIN logistica.tabla_usuarios u ON u.id_usuario = r.id_usuario
      WHERE r.codigo_unico_co = $1
      ORDER BY fecha_evento ASC; -- el más antiguo primero
    `;
    const resultHistorial = await pool.query(queryHistorial, [codigo_co]);
    res.json({
      usuarioCA: resultCA.rows.length > 0 ? resultCA.rows[0] : null,
      usuarioRecepcion: resultRecepcion.rows,
      materiales: resultMateriales.rows,
      historial: resultHistorial.rows
    });
  } catch (error) {
    console.error("Error en obtenerUsuarioPorCO:", error);
    res.status(500).json({ error: "Error en el servidor al obtener usuario" });
  }
};

const obtenerUsuarioPorJAG = async (req, res) => {
  try {
    const { codigo_jag } = req.params; 
    const queryCA = `
      SELECT 
        vu.aut_us_nombres || ' ' || COALESCE(vu.aut_us_paterno, '') || ' ' || COALESCE(vu.aut_us_materno, '') AS nombre_completo,
        vu.aut_us_ci,
        vu.aut_us_celular,
        vu.car_sigla,
        vu.car_descripcion
      FROM logistica.vw_usuarios vu
      WHERE vu.ag_unico = $1
        AND vu.car_sigla IN ('JFAA', 'JFAB')
      LIMIT 1;
    `;
    const resultCA = await pool.query(queryCA, [codigo_jag]);
    const queryRecepcion = `
      SELECT DISTINCT ON (u.id_usuario)
          u.id_usuario,
          u.nombres || ' ' || COALESCE(u.ap_paterno, '') || ' ' || COALESCE(u.ap_materno, '') AS nombre_completo,
          u.ci, 
          u.celular,
          r.codigo_unico_jag,
          r.estado_caratula,
          u.cargo_silo,
          r.fecha_de_creacion
      FROM logistica.recepcion_envio_caratulas r
      JOIN logistica.tabla_usuarios u ON u.id_usuario = r.id_usuario
      WHERE r.codigo_unico_jag = $1
        AND r.estado_caratula = 'RECEPCION'
        AND u.id_rol = 6
      ORDER BY u.id_usuario, r.fecha_de_creacion DESC;
    `;
    const resultRecepcion = await pool.query(queryRecepcion, [codigo_jag]);
    const queryMateriales = `
      SELECT 
        ic.id_item,
        ic.nombre_item,
        m.nombre_de_material,
        d.cantidad_de_materiales_enviados_total AS cantidad,
        d.estado_de_los_materiales
      FROM logistica.tabla_item_contenedor ic
      JOIN logistica.tabla_despacho_detalle d ON d.id_item = ic.id_item
      JOIN logistica.tabla_material m ON m.id_material = d.id_material
      WHERE ic.codigo_unico = $1 || '_JAG'
      ORDER BY ic.id_item, d.id_despacho_detalle;
    `;
    const resultMateriales = await pool.query(queryMateriales, [codigo_jag]);
    const queryHistorial = `
      SELECT 
        r.id_recepcion_envio,
        r.codigo_unico_jag,
        r.estado_caratula,
        COALESCE(r.fecha_hora_recepcion, r.fecha_hora_envio) AS fecha_evento,
        u.id_usuario,
        u.nombres || ' ' || COALESCE(u.ap_paterno, '') || ' ' || COALESCE(u.ap_materno, '') AS nombre_completo,
        u.ci,
        u.celular,
        u.cargo_silo
      FROM logistica.recepcion_envio_caratulas r
      JOIN logistica.tabla_usuarios u ON u.id_usuario = r.id_usuario
      WHERE r.codigo_unico_jag = $1
      ORDER BY fecha_evento ASC; -- el más antiguo primero
    `;
    const resultHistorial = await pool.query(queryHistorial, [codigo_jag]);
    res.json({
      usuarioCA: resultCA.rows.length > 0 ? resultCA.rows[0] : null,
      usuarioRecepcion: resultRecepcion.rows,
      materiales: resultMateriales.rows,
      historial: resultHistorial.rows
    });
  } catch (error) {
    console.error("Error en obtenerUsuarioPorJAG:", error);
    res.status(500).json({ error: "Error en el servidor al obtener usuario" });
  }
};

const obtenerGeomPorAE = async (req, res) => {
  try {
    let ae_unico = req.params.ae_unico || req.query.ae_unico || req.query.ae;
    let depto = req.query.depto;
    let ag_unico = req.query.ag_unico || req.query.ag;
    const ci_usuario = req.query.ci?.trim();
    const includeGeneral = req.query.general === "true";
    if (ae_unico) ae_unico = String(ae_unico).trim();
    if (depto) depto = String(depto).trim();
    if (ag_unico) ag_unico = String(ag_unico).trim();
    const responsePayload = {};
    const getResumen = (rows) => {
      const total = rows.length;
      const empadronadores = rows.filter(u => u.car_sigla && ['EMPD','EMPM','EMPB'].includes(u.car_sigla?.trim())).length;
      const jefes_ag = rows.filter(u => u.car_sigla && ['JFAA','JFAB'].includes(u.car_sigla?.trim())).length;
      const sin_rol = rows.filter(u => !u.car_sigla || u.car_sigla.trim() === '').length;
      const desglose = {};
      ['EMPD','EMPM','EMPB','JFAA','JFAB'].forEach(sigla => {
        desglose[sigla] = Number((rows.filter(u => u.car_sigla === sigla).length * 100 / (total||1)).toFixed(2));
      });
      return {
        total,
        empadronadores: { cantidad: empadronadores, porcentaje: Number((empadronadores*100/(total||1)).toFixed(2)) },
        jefes_ag: { cantidad: jefes_ag, porcentaje: Number((jefes_ag*100/(total||1)).toFixed(2)) },
        sin_rol: { cantidad: sin_rol, porcentaje: Number((sin_rol*100/(total||1)).toFixed(2)) },
        desglose
      };
    };
    if (ae_unico) {
      const geomResult = await pool.query(`
        SELECT ST_AsGeoJSON(ST_Force2D(ST_MakeValid(geom))) AS geojson, depto, mpio, ag_unico
        FROM marco_area.vw_ca_aes_6mpios
        WHERE ae_unico = $1 AND geom IS NOT NULL
      `, [ae_unico]);
      if (!geomResult.rows.length)
        return res.status(404).json({ error: "No se encontró geometría para ese AE" });
      let queryUsuarios = `
        SELECT aut_id_usuario, aut_us_nombres, aut_us_paterno, aut_us_materno, aut_us_ci, aut_us_celular,
          rol, car_sigla, depto, mpio, ag_unico
        FROM logistica.vw_usuarios
        WHERE ae_unico = $1
      `;
      const params = [ae_unico];
      if (depto) { 
        queryUsuarios += ` AND depto ILIKE $2`;
        params.push(depto);
      }
      const usuariosResult = await pool.query(queryUsuarios, params);
      const usuarios = usuariosResult.rows || [];
      const row = geomResult.rows[0];
      responsePayload.ae = {
        type: "Feature",
        geometry: JSON.parse(row.geojson),
        properties: {
          ae_unico,
          depto: row.depto,
          mpio: row.mpio,
          ag_unico: row.ag_unico,
          resumen_roles: getResumen(usuarios),
          usuarios_detalle: usuarios
        }
      };
      if (ci_usuario) {
        const usuarioRes = await pool.query(`
          SELECT id_usuario, nombres, ap_paterno, ap_materno, ci, celular
          FROM logistica.tabla_usuarios
          WHERE ci = $1
        `, [ci_usuario]);
        if (usuarioRes.rows.length) {
          const user = usuarioRes.rows[0];
          const movimientosRes = await pool.query(`
            SELECT codigo_unico_ag, codigo_unico_ae, codigo_unico_co, codigo_unico_extra, codigo_unico_jag,
              tipo_de_accion, estado_caratula, fecha_hora_recepcion, fecha_hora_envio
            FROM logistica.recepcion_envio_caratulas
            WHERE id_usuario = $1
            ORDER BY COALESCE(fecha_hora_recepcion, fecha_hora_envio) DESC
          `, [user.id_usuario]);
          const movimientos = {
            caja_ag: [],
            bolsa_ae: [],
            centro_operativo: [],
            bolsa_jag: [],
            caja_extra: []
          };
          movimientosRes.rows.forEach(m => {
            const movimientoLimpio = {};
            Object.keys(m).forEach(key => {
              if (m[key] !== null) movimientoLimpio[key] = m[key];
            });
            if (m.codigo_unico_ag) movimientos.caja_ag.push(movimientoLimpio);
            if (m.codigo_unico_ae) movimientos.bolsa_ae.push(movimientoLimpio);
            if (m.codigo_unico_co) movimientos.centro_operativo.push(movimientoLimpio);
            if (m.codigo_unico_jag) movimientos.bolsa_jag.push(movimientoLimpio);
            if (m.codigo_unico_extra) movimientos.caja_extra.push(movimientoLimpio);
          });
          responsePayload.usuario_movimientos = { usuario: user, movimientos };
        } else {
          responsePayload.usuario_movimientos = { error: "Usuario con CI no encontrado" };
        }
      }
      return res.json(responsePayload); 
    }
    if (depto) {
      const resultDepto = await pool.query(`
        SELECT *
        FROM logistica.vw_usuarios
        WHERE depto ILIKE $1
      `, [depto]);
      const usuariosDepto = resultDepto.rows || [];
      const agUnicos = [...new Set(usuariosDepto.map(u => u.ag_unico).filter(Boolean))]
        .sort((a, b) => Number(a) - Number(b));
      responsePayload.departamento = {
        tipo: "departamento",
        depto,
        resumen_roles: getResumen(usuariosDepto),
        ag_unicos: agUnicos
      };
    }
    if (ag_unico) {
      const resultAG = await pool.query(`
        SELECT DISTINCT ae_unico
        FROM marco_area.vw_ca_aes_6mpios
        WHERE ag_unico = $1
      `, [ag_unico]);
      const aeUnicos = resultAG.rows.map(r => r.ae_unico)
        .filter(Boolean)
        .sort((a, b) => Number(a) - Number(b));
      const usuariosAGRes = await pool.query(`
        SELECT aut_id_usuario, aut_us_nombres, aut_us_paterno, aut_us_materno, aut_us_ci, aut_us_celular,
          rol, car_sigla, depto, mpio, ag_unico
        FROM logistica.vw_usuarios
        WHERE ag_unico = $1
      `, [ag_unico]);
      const usuariosAG = usuariosAGRes.rows || [];
      responsePayload.ag = {
        type: "Feature",
        geometry: null, 
        properties: {
          ag_unico,
          ae_unicos: aeUnicos,
          resumen_roles: getResumen(usuariosAG),
          usuarios_detalle: usuariosAG
        }
      };
      if (ag_unico && ci_usuario) {
        const usuarioRes = await pool.query(`
          SELECT id_usuario, nombres, ap_paterno, ap_materno, ci, celular
          FROM logistica.tabla_usuarios
          WHERE ci = $1
        `, [ci_usuario]);
        if (usuarioRes.rows.length) {
          const user = usuarioRes.rows[0];
          const movimientosRes = await pool.query(`
            SELECT codigo_unico_ag, codigo_unico_ae, codigo_unico_co, codigo_unico_extra, codigo_unico_jag,
                  tipo_de_accion, estado_caratula, fecha_hora_recepcion, fecha_hora_envio
            FROM logistica.recepcion_envio_caratulas
            WHERE id_usuario = $1
            ORDER BY COALESCE(fecha_hora_recepcion, fecha_hora_envio) DESC
          `, [user.id_usuario]);
          const movimientos = { caja_ag: [], bolsa_ae: [], centro_operativo: [], bolsa_jag: [], caja_extra: [] };
          movimientosRes.rows.forEach(m => {
            const movimientoLimpio = {};
            Object.keys(m).forEach(key => { if (m[key] !== null) movimientoLimpio[key] = m[key]; });
            if (m.codigo_unico_ag) movimientos.caja_ag.push(movimientoLimpio);
            if (m.codigo_unico_ae) movimientos.bolsa_ae.push(movimientoLimpio);
            if (m.codigo_unico_co) movimientos.centro_operativo.push(movimientoLimpio);
            if (m.codigo_unico_jag) movimientos.bolsa_jag.push(movimientoLimpio);
            if (m.codigo_unico_extra) movimientos.caja_extra.push(movimientoLimpio);
          });
          responsePayload.usuario_movimientos = { usuario: user, movimientos };
        } else {
          responsePayload.usuario_movimientos = { error: "Usuario con CI no encontrado" };
        }
      }
    }
    if (includeGeneral) {
      const resultGeneral = await pool.query(`SELECT * FROM logistica.vw_usuarios`);
      const usuarios = resultGeneral.rows;
      responsePayload.general = getResumen(usuarios);
      const usuariosPorDepto = {};
      usuarios.forEach(u => {
        const d = u.depto || 'SIN_DEPARTAMENTO';
        if (!usuariosPorDepto[d]) usuariosPorDepto[d] = [];
        usuariosPorDepto[d].push(u);
      });
      responsePayload.general_por_depto = Object.keys(usuariosPorDepto).map(d => ({
        depto: d,
        resumen_roles: getResumen(usuariosPorDepto[d])
      }));
    }
    return res.json(responsePayload);
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: "Error interno del servidor." });
  }
};

const obtenerGeom = async (req, res) => {
  try {
    const { depto } = req.query; 
    let url = 'http://10.33.0.106:8080/geoserver/experimental/ows';
    const params = {
      service: 'WFS',
      version: '1.0.0',
      request: 'GetFeature',
      typeName: 'experimental:limites_departamentales',
      maxFeatures: 50,
      outputFormat: 'application/json'
    };
    const response = await axios.get(url, { params });
    let data = response.data;
    if (depto) {
      data.features = data.features.filter(f => f.properties.depto.toUpperCase() === depto.toUpperCase());
    }
    res.json(data);
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: 'Error obteniendo geometría de departamentos' });
  }
};

const retornoMaterialIndicador = async (req, res) => {
  try {
    const { id_departamento, tipos } = req.query;
    const tiposValidos = [
      'TEMATICA', 'OPERATIVO DE CAMPO', 'CAPACITACION',
      'INFORMATICA', 'DIFUSION Y COMUNICACION', 'TABLETAS',
      'GPS CARTOGRAFIA', 'LOGISTICA'
    ];
    const lista_departamentos = [
      'BENI', 'CHUQUISACA', 'COCHABAMBA', 'LA PAZ', 'ORURO',
      'PANDO', 'POTOSI', 'SANTA CRUZ', 'TARIJA', 'PRODUCCION'
    ];
    let tiposFiltrados = tipos
      ? tipos.split(',').map(t => t.trim().toUpperCase()).filter(t => tiposValidos.includes(t))
      : tiposValidos;
    if (tiposFiltrados.length === 0) tiposFiltrados = [...tiposValidos];
    const tiposPlaceholders = tiposFiltrados.map((_, i) => `$${i + 1}`).join(', ');
    let deptId = null;
    if (id_departamento) {
      if (isNaN(id_departamento)) {
        const { rows } = await pool.query(
          `SELECT id_departamento FROM logistica.tabla_departamento WHERE UPPER(nombre_departamento)=UPPER($1)`,
          [id_departamento]
        );
        if (rows.length === 0) return res.status(400).json({ error: 'Departamento no válido' });
        deptId = rows[0].id_departamento;
      } else {
        deptId = parseInt(id_departamento);
      }
    }
    const paramsDepartamentos = [...tiposFiltrados];
    if (deptId !== null) paramsDepartamentos.push(deptId);
    const condicionesDept = [
      `es.tipo_de_accion IN ('SALIDA_DE_MATERIAL','REINGRESO_DE_MATERIAL')`,
      `tm.tipo_de_material IN (${tiposPlaceholders})`
    ];
    if (deptId !== null) condicionesDept.push(`es.id_departamento = $${paramsDepartamentos.length}`);
    const whereDept = condicionesDept.length ? `WHERE ${condicionesDept.join(' AND ')}` : '';
    const queryDepartamentos = `
      SELECT 
        d.id_departamento, d.nombre_departamento, tm.tipo_de_material,
        SUM(CASE WHEN es.tipo_de_accion='SALIDA_DE_MATERIAL' THEN es.cantidad_de_materiales ELSE 0 END) AS enviados,
        SUM(CASE WHEN es.tipo_de_accion='SALIDA_DE_MATERIAL' AND es.estado_entrada_salida='ACEPTADO' THEN es.cantidad_de_materiales ELSE 0 END) AS recepcionados,
        SUM(CASE WHEN es.tipo_de_accion='REINGRESO_DE_MATERIAL' THEN es.cantidad_de_materiales ELSE 0 END) AS reingresos,
        MAX(es.fecha_solicitud) AS fecha_ultima
      FROM logistica.tabla_entrada_salida_de_materiales es
      JOIN logistica.tabla_departamento d ON es.id_departamento = d.id_departamento
      JOIN logistica.tabla_material m ON es.id_material = m.id_material
      JOIN logistica.tabla_tipo_material tm ON m.id_tipo_de_material = tm.id_tipo_de_material
      ${whereDept}
      GROUP BY d.id_departamento, d.nombre_departamento, tm.tipo_de_material
      ORDER BY d.nombre_departamento, tm.tipo_de_material;
    `;
    const { rows: rowsDepartamentos } = await pool.query(queryDepartamentos, paramsDepartamentos);
    const paramsMateriales = [...tiposFiltrados];
    let whereMateriales = [
      `es.tipo_de_accion IN ('SALIDA_DE_MATERIAL','REINGRESO_DE_MATERIAL')`,
      `tm.tipo_de_material IN (${tiposPlaceholders})`
    ];
    if (deptId !== null) {
      paramsMateriales.push(deptId);
      whereMateriales.push(`es.id_departamento = $${paramsMateriales.length}`);
    }
    const whereMaterialesClause = `WHERE ${whereMateriales.join(' AND ')}`;
    let queryMateriales;
    if (deptId === null) {
      queryMateriales = `
        SELECT 
          d.id_departamento, d.nombre_departamento,
          tm.tipo_de_material, m.nombre_de_material,
          MAX(es.fecha_solicitud) AS fecha_solicitud,
          SUM(CASE WHEN es.tipo_de_accion='SALIDA_DE_MATERIAL' THEN es.cantidad_de_materiales ELSE 0 END) AS enviados,
          SUM(CASE WHEN es.tipo_de_accion='SALIDA_DE_MATERIAL' AND es.estado_entrada_salida='ACEPTADO' THEN es.cantidad_de_materiales ELSE 0 END) AS recepcionados,
          SUM(CASE WHEN es.tipo_de_accion='REINGRESO_DE_MATERIAL' THEN es.cantidad_de_materiales ELSE 0 END) AS reingresos,
          COALESCE(dd.retorno, 0) AS retorno,
          COALESCE(dd.vacios, 0) AS vacios,
          COALESCE(dd.llenos, 0) AS llenos,
          COALESCE(dd.total, 0) AS total,
          COALESCE(dd.faltantes, 0) AS faltantes_despacho
        FROM logistica.tabla_entrada_salida_de_materiales es
        JOIN logistica.tabla_departamento d ON es.id_departamento = d.id_departamento
        JOIN logistica.tabla_material m ON es.id_material = m.id_material
        JOIN logistica.tabla_tipo_material tm ON m.id_tipo_de_material = tm.id_tipo_de_material
        LEFT JOIN (
          SELECT id_material,
            SUM(retorno) AS retorno,
            SUM(vacios) AS vacios,
            SUM(llenos) AS llenos,
            SUM(total) AS total,
            SUM(faltantes) AS faltantes
          FROM logistica.tabla_despacho_detalle
          GROUP BY id_material
        ) dd ON dd.id_material = m.id_material
        ${whereMaterialesClause}
        GROUP BY d.id_departamento, d.nombre_departamento, tm.tipo_de_material, 
          m.nombre_de_material, dd.retorno, dd.vacios, dd.llenos, dd.total, dd.faltantes
        ORDER BY d.nombre_departamento, tm.tipo_de_material, m.nombre_de_material;
      `;
    } else {
      queryMateriales = `
        SELECT 
          d.id_departamento,
          d.nombre_departamento,
          tm.tipo_de_material,
          m.nombre_de_material,
          COALESCE(SUM(CASE WHEN es.tipo_de_accion='SALIDA_DE_MATERIAL' THEN es.cantidad_de_materiales END),0) AS enviados,
          COALESCE(SUM(CASE WHEN es.tipo_de_accion='SALIDA_DE_MATERIAL' AND es.estado_entrada_salida='ACEPTADO' THEN es.cantidad_de_materiales END),0) AS recepcionados,
          COALESCE(SUM(CASE WHEN es.tipo_de_accion='REINGRESO_DE_MATERIAL' THEN es.cantidad_de_materiales END),0) AS reingresos,
          COALESCE(dd.retorno,0) AS retorno,
          COALESCE(dd.vacios,0) AS vacios,
          COALESCE(dd.llenos,0) AS llenos,
          COALESCE(dd.total,0) AS total,
          COALESCE(dd.faltantes,0) AS faltantes_despacho
        FROM logistica.tabla_departamento d
        CROSS JOIN logistica.tabla_material m
        JOIN logistica.tabla_tipo_material tm ON m.id_tipo_de_material = tm.id_tipo_de_material
        LEFT JOIN logistica.tabla_entrada_salida_de_materiales es
          ON es.id_departamento = d.id_departamento
        AND es.id_material = m.id_material
        LEFT JOIN (
          SELECT 
              dd.id_material,
              SUM(dd.retorno) AS retorno,
              SUM(dd.vacios) AS vacios,
              SUM(dd.llenos) AS llenos,
              SUM(dd.total) AS total,
              SUM(dd.faltantes) AS faltantes
          FROM logistica.tabla_item_contenedor ic
          JOIN logistica.tabla_despacho_detalle dd ON dd.id_item = ic.id_item
          -- Si id_departamento = 10, sumar de todos los departamentos
          WHERE ($${paramsMateriales.length}::int <> 10 OR ic.id_departamento IS NOT NULL)
          GROUP BY dd.id_material
        ) dd
          ON dd.id_material = m.id_material
        WHERE d.id_departamento = $${paramsMateriales.length}
          AND tm.tipo_de_material IN (${tiposPlaceholders})
        GROUP BY d.id_departamento, d.nombre_departamento, tm.tipo_de_material, m.nombre_de_material, dd.retorno, dd.vacios, dd.llenos, dd.total, dd.faltantes
        ORDER BY d.nombre_departamento, tm.tipo_de_material, m.nombre_de_material;
      `;
    }
    const { rows: rowsMateriales } = await pool.query(queryMateriales, paramsMateriales);
    const desglose_departamentos = rowsDepartamentos.map(dep => {
      const enviados = +dep.enviados || 0;
      const recepcionados = +dep.recepcionados || 0;
      const reingresos = +dep.reingresos || 0;
      const materiales = rowsMateriales
        .filter(m => m.id_departamento === dep.id_departamento && m.tipo_de_material === dep.tipo_de_material)
        .map(m => ({
          departamento: m.nombre_departamento,
          nombre_material: m.nombre_de_material,
          enviados: +m.enviados || 0,
          recepcionados: +m.recepcionados || 0,
          reingresos: +m.reingresos || 0,
          faltantes: Math.max((+m.recepcionados || 0) - (+m.reingresos || 0), 0),
          porcentaje_entregado: m.enviados > 0 ? +((m.recepcionados / m.enviados) * 100).toFixed(2) : 0,
          porcentaje_reingreso: m.enviados > 0 ? +((m.reingresos / m.enviados) * 100).toFixed(2) : 0,
          porcentaje_faltante: m.enviados > 0 ? +(100 - ((m.recepcionados / m.enviados) * 100)).toFixed(2) : 0,
          retorno: +m.retorno || 0,
          vacios: +m.vacios || 0,
          llenos: +m.llenos || 0,
          total: +m.total || 0,
          faltantes_despacho: Math.max((+m.recepcionados || 0) - (+m.reingresos || 0), 0),
          fecha_solicitud: m.fecha_solicitud
        }));
      return {
        id_departamento: dep.id_departamento,
        departamento: dep.nombre_departamento,
        tipo_material: dep.tipo_de_material,
        enviados,
        recepcionados,
        reingresos,
        faltantes: Math.max(recepcionados - reingresos, 0),
        porcentaje_entregado: enviados > 0 ? +((recepcionados / enviados) * 100).toFixed(2) : 0,
        porcentaje_reingreso: enviados > 0 ? +((reingresos / enviados) * 100).toFixed(2) : 0,
        porcentaje_faltante: enviados > 0 ? +(100 - ((recepcionados / enviados) * 100)).toFixed(2) : 0,
        fecha_ultima: dep.fecha_ultima,
        materiales
      };
    });
    const general = {
      departamento: 'GENERAL',
      enviados: desglose_departamentos.reduce((a, d) => a + d.enviados, 0),
      recepcionados: desglose_departamentos.reduce((a, d) => a + d.recepcionados, 0),
      reingresos: desglose_departamentos.reduce((a, d) => a + d.reingresos, 0)
    };
    general.faltantes = Math.max(general.recepcionados - general.reingresos, 0);
    general.porcentaje_entregado = general.enviados > 0 ? +((general.recepcionados / general.enviados) * 100).toFixed(2) : 0;
    general.porcentaje_reingreso = general.enviados > 0 ? +((general.reingresos / general.enviados) * 100).toFixed(2) : 0;
    general.porcentaje_faltante = +(100 - general.porcentaje_entregado).toFixed(2);
    let materialesGenerales = [];
    if (deptId === null) {
      const map = {};
      rowsMateriales.forEach(m => {
        const key = `${m.tipo_de_material}||${m.nombre_de_material}`;
        if (!map[key]) {
          map[key] = {
            departamento: 'GENERAL',
            nombre_material: m.nombre_de_material,
            tipo_material: m.tipo_de_material,
            enviados: +m.enviados || 0,
            recepcionados: +m.recepcionados || 0,
            reingresos: +m.reingresos || 0,
            faltantes: Math.max((+m.enviados || 0) - (+m.recepcionados || 0), 0),
            retorno: +m.retorno || 0,
            vacios: +m.vacios || 0,
            llenos: +m.llenos || 0,
            total: +m.total || 0,
            faltantes_despacho: Math.max((+m.enviados || 0) - (+m.recepcionados || 0), 0),
            fecha_solicitud: m.fecha_solicitud
          };
        } else {
          map[key].enviados += +m.enviados || 0;
          map[key].recepcionados += +m.recepcionados || 0;
          map[key].reingresos += +m.reingresos || 0;
          map[key].retorno += +m.retorno || 0;
          map[key].vacios += +m.vacios || 0;
          map[key].llenos += +m.llenos || 0;
          map[key].total += +m.total || 0;
          map[key].faltantes = Math.max(map[key].enviados - map[key].recepcionados, 0);
          map[key].faltantes_despacho = map[key].faltantes;
        }
      });
      materialesGenerales = Object.values(map).map(m => {
        m.porcentaje_entregado = m.enviados > 0 ? +((m.recepcionados / m.enviados) * 100).toFixed(2) : 0;
        m.porcentaje_reingreso = m.enviados > 0 ? +((m.reingresos / m.enviados) * 100).toFixed(2) : 0;
        m.porcentaje_faltante = +(100 - m.porcentaje_entregado).toFixed(2);
        return m;
      });
    }
    const resumen = {
      id_departamento: id_departamento || null,
      departamento: id_departamento ? (rowsDepartamentos[0]?.nombre_departamento || 'DESCONOCIDO') : 'GENERAL',
      tipos_considerados: tiposFiltrados,
      lista_departamentos,
      total_enviados: general.enviados,
      total_recepcionados: general.recepcionados,
      total_reingresos: general.reingresos,
      total_faltantes: general.faltantes,
      porcentaje_general: general.porcentaje_entregado,
      porcentaje_reingreso_general: general.porcentaje_reingreso,
      porcentaje_faltante_general: +(100 - general.porcentaje_entregado).toFixed(2)
    };
    return res.status(200).json({
      titulo: 'Indicador de Envío, Recepción y Reingreso de Materiales',
      tipos_considerados: tiposFiltrados,
      lista_departamentos,
      desglose_departamentos: deptId === null ? materialesGenerales : desglose_departamentos,
      general,
      resumen
    });
  } catch (error) {
    console.error('Error en retornoMaterialIndicador:', error);
    return res.status(500).json({ error: 'Error del servidor en Indicador de Materiales' });
  }
};

const historialPorUsuario = async (req, res) => {
  try {
    const id_usuario = req.params.id_usuario || req.query.id_usuario;
    if (!id_usuario) {
      return res.status(400).json({ error: "Debe enviar id_usuario" });
    }
    const usuarioRes = await pool.query(`
      SELECT id_usuario, nombres, ap_paterno, ap_materno, ci, celular
      FROM logistica.tabla_usuarios
      WHERE id_usuario = $1
    `, [id_usuario]);
    if (!usuarioRes.rows.length) {
      return res.status(404).json({ error: "Usuario no encontrado" });
    }
    const user = usuarioRes.rows[0];
    const movimientosRes = await pool.query(`
      SELECT 
        codigo_unico_ag,
        codigo_unico_ae,
        codigo_unico_co,
        codigo_unico_extra,
        codigo_unico_jag,
        tipo_de_accion,
        estado_caratula,
        fecha_hora_recepcion,
        fecha_hora_envio
      FROM logistica.recepcion_envio_caratulas
      WHERE id_usuario = $1
      ORDER BY COALESCE(fecha_hora_recepcion, fecha_hora_envio) DESC
    `, [id_usuario]);
    const movimientos = {
      caja_ag: [],
      bolsa_ae: [],
      centro_operativo: [],
      bolsa_jag: [],
      caja_extra: []
    };
    movimientosRes.rows.forEach(m => {
      const limpio = {};
      Object.keys(m).forEach(key => {
        if (m[key] !== null) limpio[key] = m[key];
      });
      if (m.codigo_unico_ag) movimientos.caja_ag.push(limpio);
      if (m.codigo_unico_ae) movimientos.bolsa_ae.push(limpio);
      if (m.codigo_unico_co) movimientos.centro_operativo.push(limpio);
      if (m.codigo_unico_jag) movimientos.bolsa_jag.push(limpio);
      if (m.codigo_unico_extra) movimientos.caja_extra.push(limpio);
    });
    return res.json({
      usuario: user,
      historial: movimientos
    });
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: "Error interno del servidor." });
  }
};


module.exports = {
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
};
