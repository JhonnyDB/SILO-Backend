const pool = require('../../db/db'); // Reutilizar la conexión
const QRCode = require('qrcode'); // Librería para generar QR

const obtenerCaratulas = async (req, res) => {
    try {
        const { ag_unico, ae_unico } = req.query;
        let queryCaratulas = `
            SELECT 
                td.nombre_departamento AS departamento,
                LPAD(vcam.codigomuni::TEXT, 2, '0') AS codigo_departamental,
                tm.nombre_municipio AS municipio,
                LPAD(vcam.ord_mun::TEXT, 3, '0') AS codigo_municipal,
                vcam.cod_ag AS area_agropecuaria,
                vcam.cod_ae AS area_enumerada,
                vcam.ag_unico,
                vcam.ae_unico
            FROM marco_area.vw_ca_aes_6mpios vcam 
            JOIN logistica.tabla_departamento td 
                ON LOWER(TRIM(td.nombre_departamento)) = LOWER(TRIM(vcam.depto)) 
            JOIN logistica.tabla_municipio tm 
                ON LOWER(TRIM(tm.nombre_municipio)) = LOWER(TRIM(vcam.mpio))
                AND tm.id_departamento = td.id_departamento
        `;
        const conditions = [];
        const values = [];
        if (ag_unico) {
            conditions.push("vcam.ag_unico = $1");
            values.push(ag_unico);
        }
        if (ae_unico) {
            conditions.push(`vcam.ae_unico = $${values.length + 1}`);
            values.push(ae_unico);
        }
        if (conditions.length > 0) {
            queryCaratulas += ` WHERE ${conditions.join(" AND ")}`;
        }
        queryCaratulas += " ORDER BY vcam.ag_unico ASC, vcam.ae_unico ASC;";
        const caratulasResult = await pool.query(queryCaratulas, values);
        const caratulas = caratulasResult.rows;
        const queryMaterialesAG = `
            SELECT 
                nombre_de_material, 
                cantidad_ag,
                retorno
            FROM logistica.tabla_material
            WHERE cantidad_ag IS NOT NULL AND cantidad_ag > 0;
        `;
        const materialesAGResult = await pool.query(queryMaterialesAG);
        const materialesAG = materialesAGResult.rows;
        const queryMaterialesAE = `
            SELECT 
                nombre_de_material, 
                cantidad_ae,
                retorno
            FROM logistica.tabla_material
            WHERE cantidad_ae IS NOT NULL AND cantidad_ae > 0;
        `;
        const materialesAEResult = await pool.query(queryMaterialesAE);
        const materialesAE = materialesAEResult.rows;
        const materiales_ag = materialesAG.map(mat => ({
            nombre_de_material: mat.nombre_de_material,
            cantidad_ag: mat.cantidad_ag,
            retorno: mat.retorno
        }));
        const materiales_ae = materialesAE.map(mat => ({
            nombre_de_material: mat.nombre_de_material,
            cantidad_ae: mat.cantidad_ae,
            retorno: mat.retorno
        }));
        const resultadoFinal = [];
        const agUnicosVistos = new Set();
        const agrupadosPorAg = {}; 
        for (const caratula of caratulas) {
            const { ag_unico, ae_unico } = caratula;
            if (!agrupadosPorAg[ag_unico]) {
                agrupadosPorAg[ag_unico] = [];
            }
            agrupadosPorAg[ag_unico].push(ae_unico);
        }
        for (const caratula of caratulas) {
            const { ag_unico, ae_unico } = caratula;
            const urlBase = 'https://wsilo.ine.gob.bo/api/caratulas';
            const qrAgUrl = `${urlBase}?ag_unico=${ag_unico}`;
            const qrAgCode = await QRCode.toDataURL(qrAgUrl, { errorCorrectionLevel: 'L' });
            const qrAeUrl = `${urlBase}?ae_unico=${ae_unico}`;
            const qrAeCode = await QRCode.toDataURL(qrAeUrl, { errorCorrectionLevel: 'L' });
            if (!agUnicosVistos.has(ag_unico)) {
                agUnicosVistos.add(ag_unico);
                resultadoFinal.push({
                    ag_unico,
                    qr_ag: qrAgCode,
                    nro_caja: "1/1",
                    materiales_ag,
                });
            }
            const listaAe = agrupadosPorAg[ag_unico] || [];
            const indexAe = listaAe.indexOf(ae_unico) + 1; 
            const totalAe = listaAe.length;
            resultadoFinal.push({
                ...caratula,
                qr_ae: qrAeCode,
                nro_bolsa: `${indexAe}/${totalAe}`, 
                materiales_ae,
            });
        }
        res.json(resultadoFinal);
    } catch (error) {
        console.error('Error al obtener carátulas y materiales:', error);
        res.status(500).json({ error: 'Error en el servidor' });
    }
};

const registrarCaratulasAG = async (req, res) => {
    const { id_usuario, estado_caratula, ags_qr } = req.body;
    if (!id_usuario || !estado_caratula || !ags_qr || !Array.isArray(ags_qr)) {
      return res.status(400).json({ error: "Datos incompletos o incorrectos" });
    }
    try {
      const agsUnicos = ags_qr.flatMap(grupo => grupo.ags);
      const queryValidacion = `
        SELECT DISTINCT ON (vcam.ag_unico)
        vcam.ag_unico,
        td.id_departamento,
        tm.id_municipio,
        vcam.ord_mun AS utca
        FROM marco_area.vw_ca_aes_6mpios vcam
        JOIN logistica.tabla_departamento td 
          ON LOWER(TRIM(td.nombre_departamento)) = LOWER(TRIM(vcam.depto))
        JOIN logistica.tabla_municipio tm 
          ON LOWER(TRIM(tm.nombre_municipio)) = LOWER(TRIM(vcam.mpio))
          AND tm.id_departamento = td.id_departamento
        WHERE vcam.ag_unico = ANY($1)
      `;
      const resultado = await pool.query(queryValidacion, [agsUnicos]);
      const agsValidos = resultado.rows.map(row => ({
        ag_unico: String(row.ag_unico).padStart(5, '0'),
        id_departamento: row.id_departamento,
        id_municipio: row.id_municipio,
        utca: row.utca
      }));
      const agsSolicitados = agsUnicos.map(ag => String(ag).padStart(5, '0'));
      const agsEncontrados = agsValidos.map(ag => ag.ag_unico);
      const agsNoEncontrados = agsSolicitados.filter(ag => !agsEncontrados.includes(ag));
      if (agsEncontrados.length === 0) {
        return res.status(404).json({
          error: "Ningún ag_unico válido encontrado.",
          ags_no_encontrados: agsNoEncontrados
        });
      }
      const registrados = [];
      const fallidos = [];
      for (const ag of agsValidos) {
        try {
          await pool.query(
            `INSERT INTO logistica.recepcion_envio_caratulas (
              id_departamento, id_municipio, id_usuario, utca, codigo_unico_ag, estado_caratula,
              fecha_hora_envio, fecha_hora_recepcion
            ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
            [
              ag.id_departamento,
              ag.id_municipio,
              id_usuario,
              ag.utca,
              ag.ag_unico,
              estado_caratula,
              estado_caratula === 'ENVIO' ? new Date() : null,
              estado_caratula === 'RECEPCION' ? new Date() : null
            ]
          );
          registrados.push(ag.ag_unico);
        } catch (insertError) {
          console.error(`Fallo al insertar AG ${ag.ag_unico}:`, insertError);
          fallidos.push({ ag_unico: ag.ag_unico, error: insertError.message });
        }
      }
  
      return res.status(fallidos.length > 0 ? 207 : 200).json({
        message: fallidos.length > 0
          ? "Algunos AG fueron registrados correctamente, pero otros fallaron."
          : "Todos los AG fueron registrados correctamente.",
        ags_encontrados: agsEncontrados,
        ags_registrados: registrados,
        ags_no_encontrados: agsNoEncontrados,
        ags_fallidos: fallidos
      });
    } catch (error) {
      console.error("Error al registrar carátulas AG:", error);
      return res.status(500).json({ error: "Error interno al registrar carátulas AG" });
    }
  };

  const registrarCaratulasAE = async (req, res) => {
    const { id_usuario, estado_caratula, aes_qr } = req.body;
    if (!id_usuario || !estado_caratula || !aes_qr || !Array.isArray(aes_qr)) {
      return res.status(400).json({ error: "Datos incompletos o incorrectos" });
    }
    try {
      const aesUnicos = aes_qr.flatMap(grupo => grupo.aes);
        const queryValidacion = `
        SELECT DISTINCT ON (vcam.ae_unico)
          vcam.ae_unico,
          td.id_departamento,
          tm.id_municipio,
          vcam.ord_mun AS utca
        FROM marco_area.vw_ca_aes_6mpios vcam
        JOIN logistica.tabla_departamento td 
          ON LOWER(TRIM(td.nombre_departamento)) = LOWER(TRIM(vcam.depto))
        JOIN logistica.tabla_municipio tm 
          ON LOWER(TRIM(tm.nombre_municipio)) = LOWER(TRIM(vcam.mpio))
          AND tm.id_departamento = td.id_departamento
        WHERE vcam.ae_unico = ANY($1)
      `;
      const resultado = await pool.query(queryValidacion, [aesUnicos]);
      const aesValidos = resultado.rows;
      const aesSolicitados = aesUnicos.map(ae => String(ae).padStart(6, '0'));
      const aesEncontrados = aesValidos.map(row => String(row.ae_unico).padStart(6, '0'));
      const aesNoEncontrados = aesSolicitados.filter(ae => !aesEncontrados.includes(ae));
      if (aesEncontrados.length === 0) {
        return res.status(404).json({
          error: "Ningún ae_unico válido encontrado.",
          aes_no_encontrados: aesNoEncontrados
        });
      }
        const registrosInsertar = aesValidos.map(({ ae_unico, id_departamento, id_municipio, utca }) => ({
        id_usuario,
        id_departamento,
        id_municipio,
        codigo_unico_ae: String(ae_unico).padStart(6, '0'),
        estado_caratula,
        utca,
        fecha_envio: estado_caratula === 'ENVIO' ? new Date() : null,
        fecha_recepcion: estado_caratula === 'RECEPCION' ? new Date() : null
      }));
      const registrosExitosos = [];
      const registrosFallidos = [];
      for (const registro of registrosInsertar) {
        try {
          await pool.query(
            `INSERT INTO logistica.recepcion_envio_caratulas (
              id_departamento, id_municipio, id_usuario, utca, codigo_unico_ae, estado_caratula,
              fecha_hora_envio, fecha_hora_recepcion
            ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
            [
              registro.id_departamento,
              registro.id_municipio,
              registro.id_usuario,
              registro.utca,
              registro.codigo_unico_ae,
              registro.estado_caratula,
              registro.fecha_envio,
              registro.fecha_recepcion
            ]
          );
          registrosExitosos.push(registro.codigo_unico_ae);
        } catch (insertError) {
          console.error(`Error insertando AE ${registro.codigo_unico_ae}:`, insertError.message);
          registrosFallidos.push(registro.codigo_unico_ae);
        }
      }
      return res.status(200).json({
        message: "Proceso finalizado para AE",
        total_recibidos: aesUnicos.length,
        registrados_exitosamente: registrosExitosos,
        no_registrados: [...aesNoEncontrados, ...registrosFallidos]
      });
    } catch (error) {
      console.error("Error al registrar carátulas AE:", error);
      return res.status(500).json({ error: "Error interno al registrar carátulas AE" });
    }
  };

const historial_ags = async (req, res) => {
  try {
    const query = `
      WITH datos AS (
        SELECT 
          r.codigo_unico_ag,
          r.estado_caratula,
          r.fecha_hora_envio,
          r.fecha_hora_recepcion,
          r.id_departamento,
          td.nombre_departamento,
          r.id_municipio,
          tm.nombre_municipio,
          r.id_usuario,
          CONCAT_WS(' ', u.nombres, u.ap_paterno, u.ap_materno) AS nombre_usuario,
          u.cargo_silo,
          r.utca,
          r.codigo_unico_ae,
          r.observacion,
          r.ubicacion,
          r.tipo_de_accion,
          COALESCE(r.fecha_hora_envio, r.fecha_hora_recepcion) AS fecha_ultima,
          vcam.codigomuni::TEXT AS codigo_departamental
        FROM logistica.RECEPCION_ENVIO_CARATULAS r
        LEFT JOIN logistica.TABLA_USUARIOS u ON u.id_usuario = r.id_usuario
        LEFT JOIN logistica.TABLA_DEPARTAMENTO td ON td.id_departamento = r.id_departamento
        LEFT JOIN logistica.TABLA_MUNICIPIO tm ON tm.id_municipio = r.id_municipio
        LEFT JOIN marco_area.vw_ca_aes_6mpios vcam ON vcam.ag_unico = r.codigo_unico_ag
          AND LOWER(TRIM(vcam.depto)) = LOWER(TRIM(td.nombre_departamento))
          AND LOWER(TRIM(vcam.mpio)) = LOWER(TRIM(tm.nombre_municipio))
        WHERE r.codigo_unico_ag IS NOT NULL
      ),
      ultimo_estado_por_ag AS (
        SELECT DISTINCT ON (codigo_unico_ag) *
        FROM datos
        ORDER BY codigo_unico_ag, fecha_ultima DESC
      )
      SELECT 
        uepa.codigo_unico_ag,
        jsonb_build_object(
          'estado_actual', jsonb_build_object(
            'estado_caratula', uepa.estado_caratula,
            'fecha_recepcion', TO_CHAR(uepa.fecha_hora_recepcion, 'YYYY-MM-DD'),
            'hora_recepcion', TO_CHAR(uepa.fecha_hora_recepcion, 'HH24:MI:SS'),
            'fecha_envio', TO_CHAR(uepa.fecha_hora_envio, 'YYYY-MM-DD'),
            'hora_envio', TO_CHAR(uepa.fecha_hora_envio, 'HH24:MI:SS'),
            'usuario', uepa.nombre_usuario,
            'cargo_silo', uepa.cargo_silo,
            'departamento', uepa.nombre_departamento,
            'codigo_departamental', LPAD(uepa.codigo_departamental, 2, '0'),
            'municipio', uepa.nombre_municipio,
            'utca', uepa.utca,
            'observacion', uepa.observacion,
            'ubicacion', uepa.ubicacion,
            'tipo_de_accion', uepa.tipo_de_accion
          ),
          'historial', (
            SELECT jsonb_agg(entry ORDER BY fecha_ultima DESC)
            FROM (
              SELECT DISTINCT 
                jsonb_build_object(
                  'estado_caratula', d.estado_caratula,
                  'fecha_recepcion', TO_CHAR(d.fecha_hora_recepcion, 'YYYY-MM-DD'),
                  'hora_recepcion', TO_CHAR(d.fecha_hora_recepcion, 'HH24:MI:SS'),
                  'fecha_envio', TO_CHAR(d.fecha_hora_envio, 'YYYY-MM-DD'),
                  'hora_envio', TO_CHAR(d.fecha_hora_envio, 'HH24:MI:SS'),
                  'usuario', d.nombre_usuario,
                  'cargo_silo', d.cargo_silo,
                  'departamento', d.nombre_departamento,
                  'codigo_departamental', LPAD(d.codigo_departamental, 2, '0'),
                  'municipio', d.nombre_municipio,
                  'utca', d.utca,
                  'codigo_unico_ae', d.codigo_unico_ae,
                  'observacion', d.observacion,
                  'ubicacion', d.ubicacion,
                  'tipo_de_accion', d.tipo_de_accion
                ) AS entry,
                d.fecha_ultima
              FROM datos d
              WHERE d.codigo_unico_ag = uepa.codigo_unico_ag
            ) AS ordered_entries
          )
        ) AS detalle_ag
      FROM ultimo_estado_por_ag uepa
      ORDER BY uepa.fecha_ultima DESC;
    `;
    const { rows } = await pool.query(query);
    return res.status(200).json({
      total_ags: rows.length,
      ags: rows.map(r => ({
        codigo_unico_ag: r.codigo_unico_ag,
        ...r.detalle_ag
      }))
    });
  } catch (error) {
    console.error('Error al generar historial de AGs:', error);
    return res.status(500).json({ error: 'Error interno al generar historial de AGs' });
  }
};

  const historial_aes = async (req, res) => {
    try {
      const query = `
        WITH datos AS (
          SELECT 
            r.codigo_unico_ae,
            r.estado_caratula,
            r.fecha_hora_envio,
            r.fecha_hora_recepcion,
            r.id_departamento,          
            td.nombre_departamento,
            r.id_municipio,
            tm.nombre_municipio,
            r.id_usuario,
            CONCAT_WS(' ', u.nombres, u.ap_paterno, u.ap_materno) AS nombre_usuario,
            u.cargo_silo,
            r.utca,
            r.codigo_unico_ag,
            r.observacion,
            r.ubicacion,
            r.tipo_de_accion,
            COALESCE(r.fecha_hora_envio, r.fecha_hora_recepcion) AS fecha_ultima,
            vcam.codigomuni::TEXT AS codigo_departamental
          FROM logistica.RECEPCION_ENVIO_CARATULAS r
          LEFT JOIN logistica.TABLA_USUARIOS u ON u.id_usuario = r.id_usuario
          LEFT JOIN logistica.TABLA_DEPARTAMENTO td ON td.id_departamento = r.id_departamento
          LEFT JOIN logistica.TABLA_MUNICIPIO tm ON tm.id_municipio = r.id_municipio
          LEFT JOIN marco_area.vw_ca_aes_6mpios vcam ON vcam.ae_unico = r.codigo_unico_ae
            AND LOWER(TRIM(vcam.depto)) = LOWER(TRIM(td.nombre_departamento))
            AND LOWER(TRIM(vcam.mpio)) = LOWER(TRIM(tm.nombre_municipio))
          WHERE r.codigo_unico_ae IS NOT NULL
        ),
        ultimo_estado_por_ae AS (
          SELECT DISTINCT ON (codigo_unico_ae)
            *
          FROM datos
          ORDER BY codigo_unico_ae, fecha_ultima DESC
        )
        SELECT 
          uepa.codigo_unico_ae,
          jsonb_build_object(
            'estado_actual', jsonb_build_object(
              'estado_caratula', uepa.estado_caratula,
              'fecha_recepcion', TO_CHAR(uepa.fecha_hora_recepcion, 'YYYY-MM-DD'),
              'hora_recepcion', TO_CHAR(uepa.fecha_hora_recepcion, 'HH24:MI:SS'),
              'fecha_envio', TO_CHAR(uepa.fecha_hora_envio, 'YYYY-MM-DD'),
              'hora_envio', TO_CHAR(uepa.fecha_hora_envio, 'HH24:MI:SS'),
              'usuario', uepa.nombre_usuario,
              'cargo_silo', uepa.cargo_silo,
              'departamento', uepa.nombre_departamento,
              'codigo_departamental', LPAD(uepa.codigo_departamental, 2, '0'),
              'municipio', uepa.nombre_municipio,
              'utca', uepa.utca,
              'codigo_unico_ag', uepa.codigo_unico_ag,
              'observacion', uepa.observacion,
              'ubicacion', uepa.ubicacion,
              'tipo_de_accion', uepa.tipo_de_accion
            ),
            'historial', (
              SELECT jsonb_agg(jsonb_build_object(
                'estado_caratula', d.estado_caratula,
                'fecha_recepcion', TO_CHAR(d.fecha_hora_recepcion, 'YYYY-MM-DD'),
                'hora_recepcion', TO_CHAR(d.fecha_hora_recepcion, 'HH24:MI:SS'),
                'fecha_envio', TO_CHAR(d.fecha_hora_envio, 'YYYY-MM-DD'),
                'hora_envio', TO_CHAR(d.fecha_hora_envio, 'HH24:MI:SS'),
                'usuario', d.nombre_usuario,
                'cargo_silo', d.cargo_silo,
                'departamento', d.nombre_departamento,
                'codigo_departamental', LPAD(d.codigo_departamental, 2, '0'),
                'municipio', d.nombre_municipio,
                'utca', d.utca,
                'codigo_unico_ag', d.codigo_unico_ag,
                'observacion', d.observacion,
                'ubicacion', d.ubicacion,
                'tipo_de_accion', d.tipo_de_accion
              ) ORDER BY d.fecha_ultima DESC)
              FROM datos d
              WHERE d.codigo_unico_ae = uepa.codigo_unico_ae
            )
          ) AS detalle_ae
        FROM ultimo_estado_por_ae uepa
        ORDER BY uepa.fecha_ultima DESC
      `;
      const { rows } = await pool.query(query);
      return res.status(200).json({
        total_aes: rows.length,
        aes: rows.map(r => ({
          codigo_unico_ae: r.codigo_unico_ae,
          ...r.detalle_ae
        }))
      });
    } catch (error) {
      console.error('Error al generar historial de AEs:', error);
      return res.status(500).json({ error: 'Error interno al generar historial de AEs' });
    }
  };

  const historial_co = async (req, res) => {
  try {
    const query = `
      WITH datos AS (
        SELECT 
          r.codigo_unico_co,
          r.estado_caratula,
          r.fecha_hora_envio,
          r.fecha_hora_recepcion,
          r.id_departamento,
          td.nombre_departamento,
          r.id_municipio,
          tm.nombre_municipio,
          r.id_usuario,
          CONCAT_WS(' ', u.nombres, u.ap_paterno, u.ap_materno) AS nombre_usuario,
          u.cargo_silo,
          r.utca,
          r.codigo_unico_ae,
          r.observacion,
          r.ubicacion,
          r.tipo_de_accion,
          COALESCE(r.fecha_hora_envio, r.fecha_hora_recepcion) AS fecha_ultima,
          vcam.codigomuni::TEXT AS codigo_departamental
        FROM logistica.RECEPCION_ENVIO_CARATULAS r
        LEFT JOIN logistica.TABLA_USUARIOS u 
          ON u.id_usuario = r.id_usuario
        LEFT JOIN logistica.TABLA_DEPARTAMENTO td 
          ON td.id_departamento = r.id_departamento
        LEFT JOIN logistica.TABLA_MUNICIPIO tm 
          ON tm.id_municipio = r.id_municipio
        LEFT JOIN marco_area.vw_ca_aes_6mpios vcam 
          ON vcam.ag_unico = r.codigo_unico_co
          AND LOWER(TRIM(vcam.depto)) = LOWER(TRIM(td.nombre_departamento))
          AND LOWER(TRIM(vcam.mpio)) = LOWER(TRIM(tm.nombre_municipio))
        WHERE r.codigo_unico_co IS NOT NULL
      ),
      ultimo_estado_por_co AS (
        SELECT DISTINCT ON (codigo_unico_co) *
        FROM datos
        ORDER BY codigo_unico_co, fecha_ultima DESC
      )
      SELECT 
        uepa.codigo_unico_co,
        jsonb_build_object(
          'estado_actual', jsonb_build_object(
            'estado_caratula', uepa.estado_caratula,
            'fecha_recepcion', TO_CHAR(uepa.fecha_hora_recepcion, 'YYYY-MM-DD'),
            'hora_recepcion', TO_CHAR(uepa.fecha_hora_recepcion, 'HH24:MI:SS'),
            'fecha_envio', TO_CHAR(uepa.fecha_hora_envio, 'YYYY-MM-DD'),
            'hora_envio', TO_CHAR(uepa.fecha_hora_envio, 'HH24:MI:SS'),
            'usuario', uepa.nombre_usuario,
            'cargo_silo', uepa.cargo_silo,
            'departamento', uepa.nombre_departamento,
            'codigo_departamental', LPAD(uepa.codigo_departamental, 2, '0'),
            'municipio', uepa.nombre_municipio,
            'utca', uepa.utca,
            'observacion', uepa.observacion,
            'ubicacion', uepa.ubicacion,
            'tipo_de_accion', uepa.tipo_de_accion
          ),
          'historial', (
            SELECT jsonb_agg(entry ORDER BY fecha_ultima DESC)
            FROM (
              SELECT DISTINCT 
                jsonb_build_object(
                  'estado_caratula', d.estado_caratula,
                  'fecha_recepcion', TO_CHAR(d.fecha_hora_recepcion, 'YYYY-MM-DD'),
                  'hora_recepcion', TO_CHAR(d.fecha_hora_recepcion, 'HH24:MI:SS'),
                  'fecha_envio', TO_CHAR(d.fecha_hora_envio, 'YYYY-MM-DD'),
                  'hora_envio', TO_CHAR(d.fecha_hora_envio, 'HH24:MI:SS'),
                  'usuario', d.nombre_usuario,
                  'cargo_silo', d.cargo_silo,
                  'departamento', d.nombre_departamento,
                  'codigo_departamental', LPAD(d.codigo_departamental, 2, '0'),
                  'municipio', d.nombre_municipio,
                  'utca', d.utca,
                  'codigo_unico_ae', d.codigo_unico_ae,
                  'observacion', d.observacion,
                  'ubicacion', d.ubicacion,
                  'tipo_de_accion', d.tipo_de_accion
                ) AS entry,
                d.fecha_ultima
              FROM datos d
              WHERE d.codigo_unico_co = uepa.codigo_unico_co
            ) AS ordered_entries
          )
        ) AS detalle_co
      FROM ultimo_estado_por_co uepa
      ORDER BY uepa.fecha_ultima DESC;
    `;
    const { rows } = await pool.query(query);
    return res.status(200).json({
      total_cos: rows.length,
      cos: rows.map(r => ({
        codigo_unico_co: r.codigo_unico_co,
        ...r.detalle_co
      }))
    });
  } catch (error) {
    console.error('Error al generar historial de COs:', error);
    return res.status(500).json({ error: 'Error interno al generar historial de COs' });
  }
};

  const historial_ex = async (req, res) => {
    try {
      const query = `
        WITH datos AS (
          SELECT 
            r.codigo_unico_extra,
            r.estado_caratula,
            r.fecha_hora_envio,
            r.fecha_hora_recepcion,
            r.id_departamento,
            td.nombre_departamento,
            r.id_municipio,
            tm.nombre_municipio,
            r.id_usuario,
            CONCAT_WS(' ', u.nombres, u.ap_paterno, u.ap_materno) AS nombre_usuario,
            u.cargo_silo,
            r.utca,
            r.codigo_unico_ae,
            r.observacion,
            r.ubicacion,
            r.tipo_de_accion,
            COALESCE(r.fecha_hora_envio, r.fecha_hora_recepcion) AS fecha_ultima,
            vcam.codigomuni::TEXT AS codigo_departamental
          FROM logistica.RECEPCION_ENVIO_CARATULAS r
          LEFT JOIN logistica.TABLA_USUARIOS u 
            ON u.id_usuario = r.id_usuario
          LEFT JOIN logistica.TABLA_DEPARTAMENTO td 
            ON td.id_departamento = r.id_departamento
          LEFT JOIN logistica.TABLA_MUNICIPIO tm 
            ON tm.id_municipio = r.id_municipio
          LEFT JOIN marco_area.vw_ca_aes_6mpios vcam 
            ON vcam.ag_unico = r.codigo_unico_extra
            AND LOWER(TRIM(vcam.depto)) = LOWER(TRIM(td.nombre_departamento))
            AND LOWER(TRIM(vcam.mpio)) = LOWER(TRIM(tm.nombre_municipio))
          WHERE r.codigo_unico_extra IS NOT NULL
            AND TRIM(r.codigo_unico_extra) <> ''
        ),
        ultimo_estado_por_ex AS (
          SELECT DISTINCT ON (codigo_unico_extra) *
          FROM datos
          ORDER BY codigo_unico_extra, fecha_ultima DESC
        )
        SELECT 
          uepa.codigo_unico_extra,
          jsonb_build_object(
            'estado_actual', jsonb_build_object(
              'estado_caratula', uepa.estado_caratula,
              'fecha_recepcion', TO_CHAR(uepa.fecha_hora_recepcion, 'YYYY-MM-DD'),
              'hora_recepcion', TO_CHAR(uepa.fecha_hora_recepcion, 'HH24:MI:SS'),
              'fecha_envio', TO_CHAR(uepa.fecha_hora_envio, 'YYYY-MM-DD'),
              'hora_envio', TO_CHAR(uepa.fecha_hora_envio, 'HH24:MI:SS'),
              'usuario', uepa.nombre_usuario,
              'cargo_silo', uepa.cargo_silo,
              'departamento', uepa.nombre_departamento,
              'codigo_departamental', LPAD(uepa.codigo_departamental, 2, '0'),
              'municipio', uepa.nombre_municipio,
              'utca', uepa.utca,
              'observacion', uepa.observacion,
              'ubicacion', uepa.ubicacion,
              'tipo_de_accion', uepa.tipo_de_accion
            ),
            'historial', (
              SELECT jsonb_agg(entry ORDER BY fecha_ultima DESC)
              FROM (
                SELECT DISTINCT 
                  jsonb_build_object(
                    'estado_caratula', d.estado_caratula,
                    'fecha_recepcion', TO_CHAR(d.fecha_hora_recepcion, 'YYYY-MM-DD'),
                    'hora_recepcion', TO_CHAR(d.fecha_hora_recepcion, 'HH24:MI:SS'),
                    'fecha_envio', TO_CHAR(d.fecha_hora_envio, 'YYYY-MM-DD'),
                    'hora_envio', TO_CHAR(d.fecha_hora_envio, 'HH24:MI:SS'),
                    'usuario', d.nombre_usuario,
                    'cargo_silo', d.cargo_silo,
                    'departamento', d.nombre_departamento,
                    'codigo_departamental', LPAD(d.codigo_departamental, 2, '0'),
                    'municipio', d.nombre_municipio,
                    'utca', d.utca,
                    'codigo_unico_ae', d.codigo_unico_ae,
                    'observacion', d.observacion,
                    'ubicacion', d.ubicacion,
                    'tipo_de_accion', d.tipo_de_accion
                  ) AS entry,
                  d.fecha_ultima
                FROM datos d
                WHERE d.codigo_unico_extra = uepa.codigo_unico_extra
              ) AS ordered_entries
            )
          ) AS detalle_ex
        FROM ultimo_estado_por_ex uepa
        ORDER BY uepa.fecha_ultima DESC;
      `;
      const { rows } = await pool.query(query);
      return res.status(200).json({
        total_exs: rows.length,
        exs: rows.map(r => ({
          codigo_unico_extra: r.codigo_unico_extra,
          ...r.detalle_ex
        }))
      });
    } catch (error) {
      console.error('Error al generar historial de Extras:', error);
      return res.status(500).json({ error: 'Error interno al generar historial de Extras' });
    }
    };

  const historial_jag = async (req, res) => {
    try {
      const query = `
        WITH datos AS (
          SELECT 
            r.codigo_unico_jag,
            r.estado_caratula,
            r.fecha_hora_envio,
            r.fecha_hora_recepcion,
            r.id_departamento,
            td.nombre_departamento,
            r.id_municipio,
            tm.nombre_municipio,
            r.id_usuario,
            CONCAT_WS(' ', u.nombres, u.ap_paterno, u.ap_materno) AS nombre_usuario,
            u.cargo_silo,
            r.utca,
            r.codigo_unico_ae,
            r.observacion,
            r.ubicacion,
            r.tipo_de_accion,
            COALESCE(r.fecha_hora_envio, r.fecha_hora_recepcion) AS fecha_ultima,
            vcam.codigomuni::TEXT AS codigo_departamental
          FROM logistica.RECEPCION_ENVIO_CARATULAS r
          LEFT JOIN logistica.TABLA_USUARIOS u 
            ON u.id_usuario = r.id_usuario
          LEFT JOIN logistica.TABLA_DEPARTAMENTO td 
            ON td.id_departamento = r.id_departamento
          LEFT JOIN logistica.TABLA_MUNICIPIO tm 
            ON tm.id_municipio = r.id_municipio
          LEFT JOIN marco_area.vw_ca_aes_6mpios vcam 
            ON vcam.ag_unico = r.codigo_unico_jag
            AND LOWER(TRIM(vcam.depto)) = LOWER(TRIM(td.nombre_departamento))
            AND LOWER(TRIM(vcam.mpio)) = LOWER(TRIM(tm.nombre_municipio))
          WHERE r.codigo_unico_jag IS NOT NULL
            AND TRIM(r.codigo_unico_jag) <> ''
        ),
        ultimo_estado_por_jag AS (
          SELECT DISTINCT ON (codigo_unico_jag) *
          FROM datos
          ORDER BY codigo_unico_jag, fecha_ultima DESC
        )
        SELECT 
          uepa.codigo_unico_jag,
          jsonb_build_object(
            'estado_actual', jsonb_build_object(
              'estado_caratula', uepa.estado_caratula,
              'fecha_recepcion', TO_CHAR(uepa.fecha_hora_recepcion, 'YYYY-MM-DD'),
              'hora_recepcion', TO_CHAR(uepa.fecha_hora_recepcion, 'HH24:MI:SS'),
              'fecha_envio', TO_CHAR(uepa.fecha_hora_envio, 'YYYY-MM-DD'),
              'hora_envio', TO_CHAR(uepa.fecha_hora_envio, 'HH24:MI:SS'),
              'usuario', uepa.nombre_usuario,
              'cargo_silo', uepa.cargo_silo,
              'departamento', uepa.nombre_departamento,
              'codigo_departamental', LPAD(uepa.codigo_departamental, 2, '0'),
              'municipio', uepa.nombre_municipio,
              'utca', uepa.utca,
              'observacion', uepa.observacion,
              'ubicacion', uepa.ubicacion,
              'tipo_de_accion', uepa.tipo_de_accion
            ),
            'historial', (
              SELECT jsonb_agg(entry ORDER BY fecha_ultima DESC)
              FROM (
                SELECT DISTINCT 
                  jsonb_build_object(
                    'estado_caratula', d.estado_caratula,
                    'fecha_recepcion', TO_CHAR(d.fecha_hora_recepcion, 'YYYY-MM-DD'),
                    'hora_recepcion', TO_CHAR(d.fecha_hora_recepcion, 'HH24:MI:SS'),
                    'fecha_envio', TO_CHAR(d.fecha_hora_envio, 'YYYY-MM-DD'),
                    'hora_envio', TO_CHAR(d.fecha_hora_envio, 'HH24:MI:SS'),
                    'usuario', d.nombre_usuario,
                    'cargo_silo', d.cargo_silo,
                    'departamento', d.nombre_departamento,
                    'codigo_departamental', LPAD(d.codigo_departamental, 2, '0'),
                    'municipio', d.nombre_municipio,
                    'utca', d.utca,
                    'codigo_unico_ae', d.codigo_unico_ae,
                    'observacion', d.observacion,
                    'ubicacion', d.ubicacion,
                    'tipo_de_accion', d.tipo_de_accion
                  ) AS entry,
                  d.fecha_ultima
                FROM datos d
                WHERE d.codigo_unico_jag = uepa.codigo_unico_jag
              ) AS ordered_entries
            )
          ) AS detalle_jag
        FROM ultimo_estado_por_jag uepa
        ORDER BY uepa.fecha_ultima DESC;
      `;
      const { rows } = await pool.query(query);
      return res.status(200).json({
        total_jags: rows.length,
        jags: rows.map(r => ({
          codigo_unico_jag: r.codigo_unico_jag,
          ...r.detalle_jag
        }))
      });
    } catch (error) {
      console.error('Error al generar historial de JAGs:', error);
      return res.status(500).json({ error: 'Error interno al generar historial de JAGs' });
    }
  };

  const validarCaratula = async (req, res) => {
    const { codigo } = req.params;
    try {
      const query = `
        SELECT 'AG' AS tipo, ag_unico AS codigo
        FROM marco_area.vw_ca_aes_6mpios vcam
        WHERE ag_unico = $1
        UNION
        SELECT 'AE' AS tipo, ae_unico AS codigo
        FROM marco_area.vw_ca_aes_6mpios vcam
        WHERE ae_unico = $1
      `;
      const { rows } = await pool.query(query, [codigo]);
      if (rows.length === 0) {
        return res.status(404).json({
          mensaje: 'El código no pertenece a ninguna carátula AG o AE',
          tipo: null
        });
      }
      const resultado = rows[0]; //
      return res.status(200).json({
        tipo: resultado.tipo,
        codigo: resultado.codigo,
        mensaje: `El código pertenece a una carátula tipo ${resultado.tipo}`
      });
    } catch (error) {
      console.error('Error al validar carátula:', error);
      return res.status(500).json({ error: 'Error interno del servidor' });
    }
  };

  const registrarCaratulasAgAe = async (req, res) => {
    const { id_usuario, estado_caratula, ags_aes } = req.body;
    if (!id_usuario || !estado_caratula || !Array.isArray(ags_aes)) {
      return res.status(400).json({ error: "Datos incompletos o incorrectos" });
    }
    try {
      const { rows: userRows } = await pool.query(
        `SELECT cargo_silo FROM logistica.tabla_usuarios WHERE id_usuario = $1`,
        [id_usuario]
      );
      if (!userRows.length) {
        return res.status(404).json({ error: "Usuario no encontrado" });
      }
      const cargo_observador = userRows[0].cargo_silo;
      let cargo_superior = null;
      switch (cargo_observador) {
        case 'EMPADRONADOR': cargo_superior = 'JEFE DE AREA AGROPECUARIA'; break;
        case 'JEFE DE AREA AGROPECUARIA': cargo_superior = 'UTCA'; break;
        case 'UTCA': cargo_superior = 'ESPECIALISTA DEPARTAMENTAL'; break;
        case 'ESPECIALISTA DEPARTAMENTAL': cargo_superior = 'LOGISTICO NACIONAL'; break;
        default: cargo_superior = 'LOGISTICO NACIONAL'; break;
      }
      const codigosBase = [...new Set(
        ags_aes.map(item => {
          const parts = item.codigo.trim().split('_');
          return parts[0]; 
        })
      )];
      const agsSolicitados = codigosBase.filter(c => c.length === 5);
      const aesSolicitados = codigosBase.filter(c => c.length >= 6);
      const query = `
        SELECT DISTINCT ON (vcam.ag_unico, vcam.ae_unico)
          vcam.ag_unico, vcam.ae_unico, td.id_departamento, tm.id_municipio, vcam.ord_mun AS utca
        FROM marco_area.vw_ca_aes_6mpios vcam
        JOIN logistica.tabla_departamento td ON LOWER(TRIM(td.nombre_departamento)) = LOWER(TRIM(vcam.depto))
        JOIN logistica.tabla_municipio tm ON LOWER(TRIM(tm.nombre_municipio)) = LOWER(TRIM(vcam.mpio)) AND tm.id_departamento = td.id_departamento
        WHERE vcam.ag_unico = ANY($1) OR vcam.ae_unico = ANY($2)
      `;
      const resultado = await pool.query(query, [agsSolicitados, aesSolicitados]);
      const agsValidos = new Map();
      const aesValidos = new Map();
      for (const row of resultado.rows) {
        if (row.ag_unico && agsSolicitados.includes(row.ag_unico)) {
          agsValidos.set(row.ag_unico, row);
        }
        if (row.ae_unico && aesSolicitados.includes(row.ae_unico)) {
          aesValidos.set(row.ae_unico, row);
        }
      }
      const agsEncontrados = [...agsValidos.keys()];
      const aesEncontrados = [...aesValidos.keys()];
      const codigosNoEncontrados = ags_aes
        .map(item => item.codigo)
        .filter(codigoCompleto => {
          const codigoBase = codigoCompleto.split('_')[0];
          return !agsEncontrados.includes(codigoBase) && !aesEncontrados.includes(codigoBase);
        });
      const agsRegistrados = [], aesRegistrados = [];
      for (const item of ags_aes) {
        const codigoCompleto = item.codigo?.trim();
        if (!codigoCompleto) continue;
        const [codigoBase, sufijo] = codigoCompleto.split('_');
        const ubicacion = item.ubicacion || null;
        const tipo_de_accion = item.tipo_de_accion || null;
        const fechaHora = item.fecha_hora ? new Date(item.fecha_hora) : new Date();
        const row = agsValidos.get(codigoBase) || aesValidos.get(codigoBase);
        if (!row) continue;
        try {
          if (agsValidos.has(codigoBase)) {
            let insertQuery = `
              INSERT INTO logistica.recepcion_envio_caratulas (
                id_departamento, id_municipio, id_usuario, utca,
                codigo_unico_ag, codigo_unico_co, codigo_unico_extra, codigo_unico_jag,
                estado_caratula,
                fecha_hora_envio, fecha_hora_recepcion,
                ubicacion, tipo_de_accion
              ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)
            `;
            let values = [
              row.id_departamento,
              row.id_municipio,
              id_usuario,
              row.utca,
              null, 
              null, 
              null, 
              null, 
              estado_caratula,
              estado_caratula === 'ENVIO' ? fechaHora : null,
              estado_caratula === 'RECEPCION' ? fechaHora : null,
              ubicacion,
              tipo_de_accion
            ];
            switch ((sufijo || '').toUpperCase()) {
              case 'CO':
                values[5] = codigoBase;
                break;
              case 'EX':
                values[6] = codigoBase;
                break;
              case 'JAG':
                values[7] = codigoBase;
                break;
              default:
                values[4] = codigoBase;
            }
            await pool.query(insertQuery, values);
            agsRegistrados.push(codigoCompleto);
          } else if (aesValidos.has(codigoBase)) {
            await pool.query(`
              INSERT INTO logistica.recepcion_envio_caratulas (
                id_departamento, id_municipio, id_usuario, utca,
                codigo_unico_ae, estado_caratula,
                fecha_hora_envio, fecha_hora_recepcion,
                ubicacion, tipo_de_accion
              ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)
            `, [
              row.id_departamento,
              row.id_municipio,
              id_usuario,
              row.utca,
              codigoBase,
              estado_caratula,
              estado_caratula === 'ENVIO' ? fechaHora : null,
              estado_caratula === 'RECEPCION' ? fechaHora : null,
              ubicacion,
              tipo_de_accion
            ]);
            aesRegistrados.push(codigoCompleto);
          }
          if (item.observacion || item.materiales_lista) {
            const materiales = (item.materiales_lista || "")
              .split(",")
              .map(m => m.trim())
              .filter(m => m.includes(":"))
              .map(m => {
                const [nombre, cant] = m.split(":");
                return {
                  nombre: nombre.trim(),
                  cantidad: parseInt(cant.trim()) || 0
                };
              });
            let cantidadOriginal = [];
            let cantidadFaltante = [];
            for (const mat of materiales) {
              const { rows } = await pool.query(`
                SELECT COALESCE(SUM(dd.cantidad_de_materiales_enviados_total), 0) AS total
                FROM logistica.tabla_despacho_detalle dd
                JOIN logistica.tabla_item_contenedor i ON dd.id_item = i.id_item
                JOIN logistica.tabla_material m ON dd.id_material = m.id_material
                WHERE i.codigo_unico = $1
                AND LOWER(m.nombre_de_material) = LOWER($2)
              `, [
                codigoBase, 
                mat.nombre   
              ]);
              const original = rows[0]?.total || 0;
              const faltante = Math.max(original - mat.cantidad, 0);
              cantidadOriginal.push(`${mat.nombre}: ${original}`);
              cantidadFaltante.push(`${mat.nombre}: ${faltante}`);
            }
            await pool.query(`
              INSERT INTO logistica.tabla_observaciones (
                tipo_observacion,
                titulo_observacion,
                descripcion_observacion,
                estado_observacion,
                id_usuario_observador,
                cargo_observador,
                cargo_superior,
                materiales_lista,
                cantidad_original,
                cantidad_faltante
              ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)
            `, [
              'lectura_qr',
              codigoCompleto,
              item.observacion || '',
              'OBSERVADO',
              id_usuario,
              cargo_observador,
              cargo_superior,
              item.materiales_lista || null,
              cantidadOriginal.join(", "),   
              cantidadFaltante.join(", ")   
            ]);
          }
        } catch (err) {
          console.error(`❌ Falló al insertar código ${codigoCompleto}:`, err.message);
        }
      }
      return res.status(200).json({
        message: "Códigos procesados correctamente.",
        ags_encontrados: agsEncontrados,
        aes_encontrados: aesEncontrados,
        ags_registrados: agsRegistrados,
        aes_registrados: aesRegistrados,
        codigos_no_encontrados: codigosNoEncontrados
      });
    } catch (error) {
      console.error("❌ Error general:", error);
      return res.status(500).json({ error: "Error interno al registrar carátulas" });
    }
  };


  const listarMaterialesPorCodigo = async (req, res) => {
    const { codigo } = req.body;
    if (!codigo || typeof codigo !== 'string') {
      return res.status(400).json({ error: "Código inválido o faltante" });
    }
    try {
      const codigoTrim = codigo.trim();
      let tipo = '';
      if (codigoTrim.length === 5) {
        tipo = 'ag';
      } else if (codigoTrim.length >= 6) {
        tipo = 'ae';
      } else {
        return res.status(400).json({ error: "Código no válido como AG o AE" });
      }
      const existeQuery = `
        SELECT 1 FROM marco_area.vw_ca_aes_6mpios 
        WHERE ${tipo === 'ag' ? 'ag_unico' : 'ae_unico'} = $1
        LIMIT 1
      `;
      const existeResult = await pool.query(existeQuery, [codigoTrim]);
      if (existeResult.rowCount === 0) {
        return res.status(404).json({ error: `El código ${codigoTrim} no existe.` });
      }
      const materialesQuery = `
        SELECT id_material, codigo_de_material, nombre_de_material, detalle_de_material,
              cantidad_${tipo} as cantidad
        FROM logistica.tabla_material
        WHERE cantidad_${tipo} IS NOT NULL AND cantidad_${tipo} > 0
      `;
      const materialesResult = await pool.query(materialesQuery);
      return res.status(200).json({
        tipo_detectado: tipo.toUpperCase(),
        materiales: materialesResult.rows
      });
    } catch (error) {
      console.error("Error al listar materiales:", error);
      return res.status(500).json({ error: "Error interno del servidor" });
    }
  };

  const listarMaterialesAgAeSeparados = async (req, res) => {
    try {
      const queryAg = `
        SELECT 
          nombre_de_material, 
          cantidad_ag AS cantidad
        FROM logistica.tabla_material
        WHERE cantidad_ag IS NOT NULL AND cantidad_ag > 0
      `;
      const materialesAg = await pool.query(queryAg);
      const queryAe = `
        SELECT 
          nombre_de_material, 
          cantidad_ae AS cantidad
        FROM logistica.tabla_material
        WHERE cantidad_ae IS NOT NULL AND cantidad_ae > 0
      `;
      const materialesAe = await pool.query(queryAe);
      return res.status(200).json({
        materiales_ag: materialesAg.rows,
        materiales_ae: materialesAe.rows
      });
    } catch (error) {
      console.error("Error al listar materiales AG y AE:", error);
      return res.status(500).json({ error: "Error interno del servidor" });
    }
  };


  const listarObservaciones = async (req, res) => {
    try {
      const query = `
        SELECT 
          o.id_observacion,
          o.tipo_observacion,
          o.titulo_observacion AS codigo,
          d1.nombre_departamento AS departamento_codigo,
          dm.nombre_municipio AS municipio_codigo,
          o.descripcion_observacion,
          o.estado_observacion,
          o.fecha_observacion,
          o.cargo_observador,
          o.cargo_superior,
          o.materiales_lista,
          CONCAT(u.nombres, ' ', u.ap_paterno, ' ', u.ap_materno) AS nombre_observador,
          u.departamento AS departamento_usuario
        FROM logistica.tabla_observaciones o
        JOIN logistica.tabla_usuarios u 
          ON u.id_usuario = o.id_usuario_observador
        LEFT JOIN logistica.recepcion_envio_caratulas rec 
          ON rec.codigo_unico_ag = o.titulo_observacion 
          OR rec.codigo_unico_ae = o.titulo_observacion
        LEFT JOIN logistica.tabla_departamento d1 
          ON d1.id_departamento = rec.id_departamento
          LEFT JOIN logistica.tabla_municipio dm
          ON dm.id_municipio = rec.id_municipio
        ORDER BY o.fecha_observacion DESC;
      `;
      const result = await pool.query(query);
      const observacionesFormateadas = result.rows.map((obs) => {
        const materialesSeparados = obs.materiales_lista
          ? obs.materiales_lista.split(',').map(item => item.trim())
          : [];
        return {
          ...obs,
          materiales: materialesSeparados
        };
      });
      return res.status(200).json({ observaciones: observacionesFormateadas });
    } catch (error) {
      console.error("❌ Error al listar observaciones:", error);
      return res.status(500).json({ error: "Error interno al obtener observaciones" });
    }
  };

  const getCodigosConMateriales = async (req, res) => {
    try {
      const { rows } = await pool.query(`
        SELECT
          ic.codigo_unico,
          json_agg(
            json_build_object(
              'material', m.nombre_de_material,
              'cantidad', dd.cantidad_de_materiales_enviados_total
          )
          ) FILTER (WHERE dd.id_despacho_detalle IS NOT NULL) AS materiales
        FROM logistica.tabla_item_contenedor ic
        LEFT JOIN logistica.tabla_despacho_detalle dd ON ic.id_item = dd.id_item
        LEFT JOIN logistica.tabla_material m ON dd.id_material = m.id_material
        LEFT JOIN logistica.tabla_tipo_material tm ON m.id_tipo_de_material = tm.id_tipo_de_material
        GROUP BY ic.codigo_unico
        ORDER BY ic.codigo_unico DESC
      `);
      res.status(200).json({
        message: 'Códigos con sus materiales correctamente obtenidos.',
        data: rows
      });
    } catch (error) {
      console.error('Error al obtener los códigos con materiales:', error);
      res.status(500).json({ message: 'Error interno del servidor', error: error.message });
    }
  };

const listarObservacionesConMateriales = async (req, res) => {
  try {
    const { rows } = await pool.query(`
      SELECT
        o.id_observacion,
        o.tipo_observacion,
        o.titulo_observacion as codigo,
        o.descripcion_observacion,
        o.estado_observacion,
        o.fecha_observacion,
        o.id_usuario_observador,
        o.cargo_observador,
        o.cargo_superior,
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
        END AS materiales
      FROM logistica.tabla_observaciones o
      ORDER BY o.id_observacion DESC;
    `);
    res.status(200).json({
      message: 'Observaciones con materiales extraídos correctamente.',
      data: rows
    });
  } catch (error) {
    console.error('Error al listar observaciones con materiales:', error);
    res.status(500).json({ message: 'Error interno del servidor', error: error.message });
  }
};

  async function obtenerStockRestante(titulo, material) {
    if (/^\d{5}$/.test(titulo)) {
      const codigoEx = `${titulo}_EX`;
      const { rows } = await pool.query(`
        SELECT SUM(d.cantidad_de_materiales_enviados_total) AS restante
        FROM logistica.tabla_despacho_detalle d
        JOIN logistica.tabla_item_contenedor i ON d.id_item = i.id_item
        JOIN logistica.tabla_material m ON d.id_material = m.id_material
        WHERE i.codigo_unico = $1 AND m.nombre_de_material = $2
      `, [codigoEx, material]);
      return rows[0]?.restante || 0;
    } else if (/^\d{7}$/.test(titulo)) {
      const codigoEx = `${titulo.substring(0,5)}_EX`;
      const { rows } = await pool.query(`
        SELECT SUM(d.cantidad_de_materiales_enviados_total) AS restante
        FROM logistica.tabla_despacho_detalle d
        JOIN logistica.tabla_item_contenedor i ON d.id_item = i.id_item
        JOIN logistica.tabla_material m ON d.id_material = m.id_material
        WHERE i.codigo_unico = $1 AND m.nombre_de_material = $2
      `, [codigoEx, material]);
      return rows[0]?.restante || 0;
    } else if (/_CO$|_EX$|_JAG$/i.test(titulo)) {
      const { rows: itemRows } = await pool.query(`
        SELECT id_departamento FROM logistica.tabla_item_contenedor
        WHERE codigo_unico = $1
      `, [titulo]);
      if (itemRows.length === 0) return 0;
      const id_departamento = itemRows[0].id_departamento;
      const columnasDepto = {
        1: 'cantidad_lapaz',
        2: 'cantidad_cochabamba',
        3: 'cantidad_santacruz',
        4: 'cantidad_oruro',
        5: 'cantidad_potosi',
        6: 'cantidad_tarija',
        7: 'cantidad_beni',
        8: 'cantidad_pando',
        9: 'cantidad_chuquisaca'
      };
      const col = columnasDepto[id_departamento];
      if (!col) return 0;
      const { rows } = await pool.query(`
        SELECT ${col} AS restante
        FROM logistica.tabla_material
        WHERE nombre_de_material = $1
      `, [material]);
      return rows[0]?.restante || 0;
    }
    return 0;
  }

  async function obtenerCantidadOriginal(codigoUnico, material) {
    try {
      if (!codigoUnico || !material) return 0;
      const query = `
        SELECT COALESCE(SUM(dd.cantidad_de_materiales_enviados_total)::bigint, 0) AS cantidad_original,
              ARRAY_AGG(json_build_object(
                'id_despacho_detalle', dd.id_despacho_detalle,
                'codigo_unico', i.codigo_unico,
                'nombre_de_material', m.nombre_de_material,
                'cantidad_enviada', dd.cantidad_de_materiales_enviados_total
              )) AS detalles
        FROM logistica.tabla_despacho_detalle dd
        JOIN logistica.tabla_item_contenedor i ON dd.id_item = i.id_item
        JOIN logistica.tabla_material m ON dd.id_material = m.id_material
        WHERE i.codigo_unico = $1
        AND LOWER(m.nombre_de_material) = LOWER($2)
      `;
      const params = [codigoUnico, material];
      const { rows } = await pool.query(query, params);
      const cantidadOriginal = rows[0]?.cantidad_original
        ? parseInt(rows[0].cantidad_original, 10)
        : 0;
      return cantidadOriginal;
    } catch (err) {
      console.error('Error en obtenerCantidadOriginal:', err);
      return 0;
    }
  }

  const listarObservacionesCaratulas = async (req, res) => {
    const { id_usuario } = req.body;
    if (!id_usuario) {
      return res.status(400).json({ message: 'ID de usuario requerido' });
    }
    try {
      const { rows: userRows } = await pool.query(`
        SELECT id_rol, departamento
        FROM logistica.tabla_usuarios
        WHERE id_usuario = $1
      `, [id_usuario]);
      if (userRows.length === 0) {
        return res.status(404).json({ message: 'Usuario no encontrado' });
      }
      const { id_rol, departamento } = userRows[0];
      let rol_observador = null;
      if (id_rol === 6) rol_observador = 3;
      else if (id_rol === 5) rol_observador = 6;
      else if (id_rol === 2) rol_observador = 5;
      let observaciones = [];
      if (id_rol === 4) {
        const { rows } = await pool.query(`
          SELECT 
            obs.id_observacion,
            obs.tipo_observacion,
            obs.titulo_observacion,
            obs.descripcion_observacion,
            obs.estado_observacion,
            obs.fecha_observacion,
            obs.comentario,
            obs.materiales_lista,
            u.id_usuario AS id_usuario_observador,
            u.id_rol AS id_rol_observador,
            r.rol AS rol_observador,
            u.nombres || ' ' || u.ap_paterno || ' ' || u.ap_materno AS nombre_observador,
            u.departamento AS departamento_observador,
            CASE 
              WHEN u.id_rol = 3 THEN 'JEFE DE ÁREA AGROPECUARIA'
              WHEN u.id_rol = 6 THEN 'LOGÍSTICO DEPARTAMENTAL'
              WHEN u.id_rol = 5 THEN 'EMPADRONADOR'
              ELSE 'ROL DESCONOCIDO'
            END AS rol_a_solventar,
            u.departamento AS departamento_a_solventar
          FROM logistica.tabla_observaciones obs
          JOIN logistica.tabla_usuarios u ON obs.id_usuario_observador = u.id_usuario
          JOIN logistica.tabla_rol r ON u.id_rol = r.id_rol
          WHERE obs.estado_observacion = 'OBSERVADO'
          ORDER BY obs.fecha_observacion DESC
        `);
        observaciones = rows;
      } else if (rol_observador) {
        const { rows } = await pool.query(`
          SELECT 
            obs.id_observacion,
            obs.tipo_observacion,
            obs.titulo_observacion,
            obs.descripcion_observacion,
            obs.estado_observacion,
            obs.fecha_observacion,
            obs.comentario,
            obs.materiales_lista,
            u.id_usuario AS id_usuario_observador,
            u.id_rol AS id_rol_observador,
            r.rol AS rol_observador,
            u.nombres || ' ' || u.ap_paterno || ' ' || u.ap_materno AS nombre_observador,
            u.departamento AS departamento_observador,
            CASE 
              WHEN u.id_rol = 3 THEN 'JEFE DE ÁREA AGROPECUARIA'
              WHEN u.id_rol = 6 THEN 'LOGÍSTICO DEPARTAMENTAL'
              WHEN u.id_rol = 5 THEN 'EMPADRONADOR'
              ELSE 'ROL DESCONOCIDO'
            END AS rol_a_solventar,
            u.departamento AS departamento_a_solventar
          FROM logistica.tabla_observaciones obs
          JOIN logistica.tabla_usuarios u ON obs.id_usuario_observador = u.id_usuario
          JOIN logistica.tabla_rol r ON u.id_rol = r.id_rol
          WHERE obs.estado_observacion = 'OBSERVADO'
            AND u.id_rol = $1
            AND LOWER(u.departamento) = LOWER($2)
          ORDER BY obs.fecha_observacion DESC
        `, [rol_observador, departamento]);
        observaciones = rows;
      } else {
        return res.status(200).json({ message: 'No autorizado para ver observaciones', data: [] });
      }
      for (let obs of observaciones) {
        const materiales = obs.materiales_lista
          ? obs.materiales_lista.split(',').map(m => m.trim())
          : [];
        obs.stock_disponible = [];
        for (let mat of materiales) {
          const [nombre, cantidadStr] = mat.split(':').map(x => x.trim());
          const cantidad = parseInt(cantidadStr, 10) || 0;
          const restante = await obtenerStockRestante(obs.titulo_observacion, nombre);
          const cantidad_original = await obtenerCantidadOriginal(obs.titulo_observacion, nombre);
          obs.stock_disponible.push({
            material: nombre,
            solicitado: cantidad,
            cantidad_original,
            restante,
            puede_solventar: Math.min(cantidad, restante)
          });
        }
      }
      res.status(200).json({
        message: 'Observaciones filtradas correctamente.',
        data: observaciones
      });
    } catch (error) {
      console.error('❌ Error al listar observaciones:', error.message);
      res.status(500).json({
        message: 'Error interno al obtener observaciones',
        error: error.message
      });
    }
  };

  const solventarObservacion = async (req, res) => {
    const items = req.body; 
    if (!Array.isArray(items) || items.length === 0) {
      return res.status(400).json({ message: 'Se debe enviar un array de observaciones' });
    }
    const depCol = {
      'La Paz': 'cantidad_lapaz',
      'Cochabamba': 'cantidad_cochabamba',
      'Santa Cruz': 'cantidad_santacruz',
      'Oruro': 'cantidad_oruro',
      'Potosi': 'cantidad_potosi',
      'Tarija': 'cantidad_tarija',
      'Beni': 'cantidad_beni',
      'Pando': 'cantidad_pando',
      'Chuquisaca': 'cantidad_chuquisaca'
    };
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      const resultados = [];
      for (const item of items) {
        const { id_observacion, nombre_material, cantidad, id_usuario, comentario } = item;
        if (!id_observacion || !nombre_material || !cantidad || !id_usuario) {
          throw new Error(`Faltan parámetros en id_observacion ${id_observacion}`);
        }
        if (cantidad <= 0) {
          throw new Error(`Cantidad inválida en id_observacion ${id_observacion}`);
        }
        const { rows: obsRows } = await client.query(
          `SELECT titulo_observacion, materiales_lista, cantidad_faltante, cantidad_original, estado_observacion, comentario
            FROM logistica.tabla_observaciones
            WHERE id_observacion = $1
            FOR UPDATE`,
          [id_observacion]
        );
        if (obsRows.length === 0) throw new Error(`Observación ${id_observacion} no encontrada`);
        const tituloObs = (obsRows[0].titulo_observacion || '').trim();
        let materialesLista = obsRows[0].materiales_lista;
        let cantidadFaltante = obsRows[0].cantidad_faltante;
        let cantidadOriginal = obsRows[0].cantidad_original;
        let comentarioActual = obsRows[0].comentario;
        if (!tituloObs || !materialesLista || !cantidadFaltante || !cantidadOriginal) {
          throw new Error(`Observación ${id_observacion} incompleta`);
        }
        const { rows: itemRows } = await client.query(
          `SELECT id_item, id_departamento
            FROM logistica.tabla_item_contenedor
            WHERE codigo_unico = $1
            LIMIT 1`,
          [tituloObs]
        );
        if (itemRows.length === 0) throw new Error(`Item no encontrado para ${tituloObs}`);
        const id_departamento_item = itemRows[0].id_departamento;
        const { rows: depRows } = await client.query(
          `SELECT nombre_departamento FROM logistica.tabla_departamento WHERE id_departamento = $1`,
          [id_departamento_item]
        );
        if (depRows.length === 0) throw new Error(`Departamento del item ${tituloObs} no encontrado`);
        const nombreDepto = depRows[0].nombre_departamento;
        const columnaDepto = depCol[nombreDepto];
        const { rows: matRows } = await client.query(
          `SELECT id_material FROM logistica.tabla_material WHERE nombre_de_material = $1 LIMIT 1`,
          [nombre_material]
        );
        if (matRows.length === 0) throw new Error(`Material '${nombre_material}' no existe`);
        const id_material = matRows[0].id_material;
        const parseLista = (txt) => txt.split(',').map(p => {
          const [n, q] = p.split(':'); return { name: n.trim(), qty: parseInt(q.trim(), 10) || 0 };
        });
        const buildLista = (arr) => arr.map(it => `${it.name}: ${it.qty}`).join(', ');
        let listaActual = parseLista(materialesLista);
        let listaFaltante = parseLista(cantidadFaltante);
        let listaOriginal = parseLista(cantidadOriginal);
        const idxActual = listaActual.findIndex(it => it.name.toLowerCase() === nombre_material.toLowerCase());
        const idxFaltante = listaFaltante.findIndex(it => it.name.toLowerCase() === nombre_material.toLowerCase());
        const idxOriginal = listaOriginal.findIndex(it => it.name.toLowerCase() === nombre_material.toLowerCase());
        if (idxActual === -1 || idxFaltante === -1 || idxOriginal === -1) {
          throw new Error(`El material '${nombre_material}' no está en las listas`);
        }
        const faltante = listaFaltante[idxFaltante].qty;
        if (cantidad > faltante) {
          throw new Error(`Cantidad a solventar excede el faltante (${faltante}) en id_observacion ${id_observacion}`);
        }
        const suf = tituloObs.toUpperCase();
        const esEspecial = suf.endsWith('_EX') || suf.endsWith('_CO') || suf.endsWith('_JAG');
        if (esEspecial && columnaDepto) {
          const matLockQuery = `SELECT ${columnaDepto} FROM logistica.tabla_material WHERE id_material = $1 FOR UPDATE`;
          const { rows: matLock } = await client.query(matLockQuery, [id_material]);
          const disponibleDept = Number(matLock[0][columnaDepto] || 0);
          if (disponibleDept < cantidad) {
            throw new Error(`No hay suficiente stock en departamento (${nombreDepto}) para '${nombre_material}'`);
          }
          await client.query(`UPDATE logistica.tabla_material SET ${columnaDepto} = ${columnaDepto} - $1 WHERE id_material = $2`,
            [cantidad, id_material]);
        }
        listaActual[idxActual].qty += cantidad;
        listaFaltante[idxFaltante].qty -= cantidad;
        const nuevaListaActual = buildLista(listaActual);
        const nuevaListaFaltante = buildLista(listaFaltante);
        if (comentario && comentario.trim()) {
          const stamp = new Date().toISOString().replace('T', ' ').substring(0, 19);
          comentarioActual = (comentarioActual ? comentarioActual + '\n' : '') +
            `[${stamp}] (${id_usuario}) ${nombre_material} +${cantidad} | ${comentario.trim()}`;
        }
        await client.query(
          `INSERT INTO logistica.historial_solventaciones
          (id_observacion, codigo_unico, material, cantidad_solventada, id_usuario)
          VALUES ($1, $2, $3, $4, $5)`,
          [id_observacion, tituloObs, nombre_material, cantidad, id_usuario]
        );
        const todoResuelto = listaFaltante.every(it => it.qty === 0);
        if (todoResuelto) {
          await client.query(
            `UPDATE logistica.tabla_observaciones
            SET materiales_lista = $2,
                cantidad_faltante = NULL,
                estado_observacion = 'RESUELTO',
                fecha_resuelto = NOW(),
                id_usuario_resolvio = $3,
                comentario = $4
            WHERE id_observacion = $1`,
            [id_observacion, nuevaListaActual, id_usuario, comentarioActual || null]
          );
        } else {
          await client.query(
            `UPDATE logistica.tabla_observaciones
            SET materiales_lista = $2,
                cantidad_faltante = $3,
                comentario = COALESCE($4, comentario)
            WHERE id_observacion = $1`,
            [id_observacion, nuevaListaActual, nuevaListaFaltante, comentarioActual || null]
          );
        }
        resultados.push({
          id_observacion,
          codigo_unico: tituloObs,
          material: nombre_material,
          cantidad_solventada: cantidad,
          materiales_lista: nuevaListaActual,
          cantidad_faltante: nuevaListaFaltante,
          departamento_afectado: esEspecial ? nombreDepto : null
        });
      }
      await client.query('COMMIT');
      res.status(200).json({
        message: '✅ Todas las observaciones procesadas correctamente',
        data: resultados
      });
    } catch (error) {
      await client.query('ROLLBACK');
      console.error('❌ Error al solventar observaciones:', error);
      res.status(500).json({ message: 'Error interno al solventar observaciones', error: error.message });
    } finally {
      client.release();
    }
  };

  const obtenerDestinoCaratula = async (req, res) => {
    const { codigo_unico, tipo } = req.body; 
    if (!codigo_unico) {
      return res.status(400).json({ message: 'Código único requerido' });
    }
    const columnasMap = {
      ag: 'codigo_unico_ag',
      ae: 'codigo_unico_ae',
      co: 'codigo_unico_co',
      extra: 'codigo_unico_extra',
      jag: 'codigo_unico_jag'
    };
    const flujoIda = { 4: 2, 2: 5, 5: 6, 6: 3 };
    const flujoRetorno = { 3: 6, 6: 5, 5: 2, 2: 4 };
    try {
      const { rows: registros } = await pool.query(`
        SELECT 
          rec.id_recepcion_envio,
          rec.codigo_unico_ag,
          rec.codigo_unico_ae,
          rec.codigo_unico_co,
          rec.codigo_unico_extra,
          rec.codigo_unico_jag,
          rec.estado_caratula,
          rec.fecha_de_creacion,
          rec.id_departamento AS departamento_destino_id,
          d.nombre_departamento AS departamento_destino_nombre,
          u.id_usuario AS usuario_origen_id,
          u.id_rol AS usuario_id_rol,
          r.rol AS usuario_nombre_rol,
          (u.nombres || ' ' || u.ap_paterno || ' ' || u.ap_materno) AS usuario_nombre_completo
        FROM logistica.recepcion_envio_caratulas rec
        JOIN logistica.tabla_usuarios u ON rec.id_usuario = u.id_usuario
        JOIN logistica.tabla_rol r ON u.id_rol = r.id_rol
        LEFT JOIN logistica.tabla_departamento d ON rec.id_departamento = d.id_departamento
        WHERE $1 IN (
          rec.codigo_unico_ag,
          rec.codigo_unico_ae,
          rec.codigo_unico_co,
          rec.codigo_unico_extra,
          rec.codigo_unico_jag
        )
        ORDER BY rec.fecha_de_creacion ASC
      `, [codigo_unico]);
      if (!registros.length) {
        return res.status(404).json({ message: 'Código no encontrado' });
      }
      const ultimoRegistro = registros[registros.length - 1];
      const { usuario_id_rol: id_rol, departamento_destino_nombre: departamentoDestino } = ultimoRegistro;
      const tipos = tipo && columnasMap[tipo] ? [tipo] : Object.keys(columnasMap);
      const numero_envios = {};
      tipos.forEach(t => {
        const col = columnasMap[t];
        const count = registros.filter(r => r.estado_caratula === 'ENVIO' && r[col] === codigo_unico).length;
        numero_envios[t] = {
          cantidad: count,
          flujo: count > 0 ? (count <= 4 ? 'IDA' : 'RETORNO') : null,
          rol_destino: count > 0 ? ((count <= 4 ? flujoIda[id_rol] : flujoRetorno[id_rol]) || null) : null
        };
      });
      let rolDestino = null;
      const ultimoTipo = tipos.reverse().find(t => numero_envios[t].cantidad > 0);
      if (ultimoTipo) {
        rolDestino = numero_envios[ultimoTipo].rol_destino;
      }
      let usuariosDestino = [];
      if (rolDestino) {
        const { rows } = await pool.query(`
          SELECT 
            u.id_usuario, 
            u.id_rol AS usuario_id_rol, 
            r.rol AS nombre_rol, 
            u.departamento, 
            (u.nombres || ' ' || u.ap_paterno || ' ' || u.ap_materno) AS nombre_completo
          FROM logistica.tabla_usuarios u
          JOIN logistica.tabla_rol r ON u.id_rol = r.id_rol
          WHERE u.id_rol = $1
            AND LOWER(u.departamento) = LOWER($2)
        `, [rolDestino, departamentoDestino]);
        usuariosDestino = rows;
      }
      res.status(200).json({
        message: 'Destino calculado correctamente.',
        codigo_unico,
        numero_envios,  
        rol_origen: id_rol,
        ultimo_usuario: {
          id: ultimoRegistro.usuario_origen_id,
          rol_id: ultimoRegistro.usuario_id_rol,
          rol_nombre: ultimoRegistro.usuario_nombre_rol,
          nombre_completo: ultimoRegistro.usuario_nombre_completo
        },
        departamento_destino: departamentoDestino,
        usuarios_destino: usuariosDestino
      });
    } catch (error) {
      console.error('❌ Error al obtener destino:', error.message);
      res.status(500).json({
        message: 'Error interno al calcular destino',
        error: error.message
      });
    }
  };

  const obtenerCodigosPorUsuario = async (req, res) => {
    const { id_usuario } = req.body;
    if (!id_usuario) return res.status(400).json({ message: 'id_usuario requerido' });
    const columnasMap = {
      ag: 'codigo_unico_ag',
      ae: 'codigo_unico_ae',
      co: 'codigo_unico_co',
      extra: 'codigo_unico_extra',
      jag: 'codigo_unico_jag'
    };
    const flujoIda = { 4: 2, 2: 5, 5: 6, 6: 3 };
    const flujoRetorno = { 3: 6, 6: 5, 5: 2, 2: 4 };
    try {
      const { rows: usuario } = await pool.query(`
        SELECT u.id_usuario, u.id_rol AS rol_id, u.departamento,
          (u.nombres || ' ' || u.ap_paterno || ' ' || u.ap_materno) AS nombre_completo
        FROM logistica.tabla_usuarios u
        WHERE u.id_usuario = $1
      `, [id_usuario]);
      if (!usuario.length) return res.status(404).json({ message: 'Usuario no encontrado' });
      const { rol_id: rolUsuario, departamento: deptUsuario, nombre_completo: nombreUsuario } = usuario[0];
      const { rows: registros } = await pool.query(`
        SELECT 
          rec.id_recepcion_envio,
          rec.codigo_unico_ag,
          rec.codigo_unico_ae,
          rec.codigo_unico_co,
          rec.codigo_unico_extra,
          rec.codigo_unico_jag,
          rec.estado_caratula,
          rec.fecha_de_creacion,
          rec.id_departamento AS departamento_destino_id,
          d.nombre_departamento AS departamento_destino_nombre,
          u.id_usuario AS usuario_origen_id,
          u.id_rol AS usuario_id_rol,
          r.rol AS rol_origen_nombre,
          (u.nombres || ' ' || u.ap_paterno || ' ' || u.ap_materno) AS usuario_origen_nombre_completo
        FROM logistica.recepcion_envio_caratulas rec
        JOIN logistica.tabla_usuarios u ON rec.id_usuario = u.id_usuario
        JOIN logistica.tabla_rol r ON u.id_rol = r.id_rol
        LEFT JOIN logistica.tabla_departamento d ON rec.id_departamento = d.id_departamento
        WHERE rec.estado_caratula = 'ENVIO'
        ORDER BY rec.fecha_de_creacion ASC
      `);
      const codigos_por_usuario = {};
      for (let tipo of Object.keys(columnasMap)) {
        const col = columnasMap[tipo];
        const registrosTipo = registros.filter(r => r[col]);
        const ultimoPorCodigo = {};
        for (let r of registrosTipo) {
          ultimoPorCodigo[r[col]] = r;
        }
        const codigosFiltrados = [];
        for (let codigo of Object.keys(ultimoPorCodigo)) {
          const r = ultimoPorCodigo[codigo];
          const numero_envios = registrosTipo.filter(rr => rr[col] === r[col]).length;
          const flujo = numero_envios <= 4 ? 'IDA' : 'RETORNO';
          if (rolUsuario === 4) {
            codigosFiltrados.push({
              codigo: r[col],
              flujo,
              numero_envios,
              rol_origen: r.usuario_id_rol,
              rol_origen_nombre: r.rol_origen_nombre,
              nombre_origen: r.usuario_origen_nombre_completo
            });
          } else {
            const rolDestino = flujo === 'IDA' ? flujoIda[r.usuario_id_rol] : flujoRetorno[r.usuario_id_rol];
            if (rolDestino === rolUsuario && r.departamento_destino_nombre.toLowerCase() === deptUsuario.toLowerCase()) {
              codigosFiltrados.push({
                codigo: r[col],
                flujo,
                numero_envios,
                rol_origen: r.usuario_id_rol,
                rol_origen_nombre: r.rol_origen_nombre,
                nombre_origen: r.usuario_origen_nombre_completo
              });
            }
          }
        }
        if (codigosFiltrados.length > 0) {
          codigos_por_usuario[tipo] = codigosFiltrados;
        }
      }
      res.status(200).json({
        message: 'Códigos enviados al usuario filtrados correctamente',
        usuario_destino: {
          id: id_usuario,
          nombre: nombreUsuario,
          rol_id: rolUsuario,
          departamento: deptUsuario
        },
        codigos_por_usuario
      });
    } catch (error) {
      console.error('❌ Error al obtener códigos por usuario:', error.message);
      res.status(500).json({
        message: 'Error interno al calcular códigos por usuario',
        error: error.message
      });
    }
  };

const obtenerCodigosCaja = async (req, res) => {
  try {
    const { rows } = await pool.query(`
      SELECT DISTINCT ON (tic.codigo_unico, d.nombre_departamento)
        tic.codigo_unico AS codigo_caja,
        d.nombre_departamento AS departamento_destino,
        tic.fecha_creacion
      FROM logistica.tabla_item_contenedor tic
      JOIN logistica.tabla_usuarios u 
        ON tic.id_usuario = u.id_usuario
      JOIN logistica.tabla_departamento d 
        ON tic.id_departamento = d.id_departamento
      WHERE tic.codigo_unico ~ '^[0-9]{5}$'
      ORDER BY tic.codigo_unico, d.nombre_departamento, tic.fecha_creacion DESC
    `);
    const { rows: encargados } = await pool.query(`
      SELECT cargo_silo, 
        nombres || ' ' || COALESCE(ap_paterno,'') || ' ' || COALESCE(ap_materno,'') AS nombre
      FROM logistica.tabla_usuarios
      WHERE cargo_silo IN ('PRODUCCION','ALMACEN','DISTRIBUCION')
    `);
    const encargadoProduccion   = encargados.find(e => e.cargo_silo === "PRODUCCION")?.nombre   || "No asignado";
    const encargadoAlmacen      = encargados.find(e => e.cargo_silo === "ALMACEN")?.nombre      || "No asignado";
    const encargadoDistribucion = encargados.find(e => e.cargo_silo === "DISTRIBUCION")?.nombre || "No asignado";
    const fecha = new Date().toLocaleDateString("es-BO", { timeZone: "America/La_Paz" });
    const hora  = new Date().toLocaleTimeString("es-BO", { timeZone: "America/La_Paz" });
    res.status(200).json({
      message: 'Códigos de cajas (AG) listados correctamente',
      fecha_consulta: fecha,
      hora_consulta: hora,
      encargado_produccion: encargadoProduccion,
      encargado_almacen: encargadoAlmacen,
      encargado_distribucion: encargadoDistribucion,
      codigos: rows
    });
  } catch (error) {
    console.error('❌ Error al obtener códigos de caja:', error.message);
    res.status(500).json({
      message: 'Error interno al obtener códigos de caja',
      error: error.message
    });
  }
};



module.exports = {
    obtenerCaratulas,
    historial_ags,
    historial_aes,
    historial_co,
    historial_ex,
    historial_jag,
    validarCaratula,
    registrarCaratulasAG,
    registrarCaratulasAE,
    registrarCaratulasAgAe,
    listarMaterialesPorCodigo,
    listarMaterialesAgAeSeparados,
    listarObservaciones,
    getCodigosConMateriales,
    listarObservacionesConMateriales,
    listarObservacionesCaratulas,
    obtenerDestinoCaratula,
    obtenerCodigosPorUsuario,
    obtenerCodigosCaja,
    solventarObservacion
};
