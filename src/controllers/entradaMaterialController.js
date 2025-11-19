const pool = require('../../db/db');

const getAllEntries = async (req, res) => {
    try {
        const entradasResult = await pool.query(`
            SELECT 
                es.Codigo_Formulario,
                es.Form_Log,
                es.tipo_de_accion,
                es.Fecha_Solicitud, 
                es.Cantidad_de_materiales, 
                es.clasificacion, 
                es.Destino,
                CONCAT(u.nombres, ' ', u.ap_paterno, ' ', u.ap_materno) AS nombre_usuario,
                CONCAT(ur.nombres, ' ', ur.ap_paterno, ' ', ur.ap_materno) AS nombre_usuario_receptor,
                m.nombre_de_material
            FROM 
                logistica.TABLA_ENTRADA_SALIDA_DE_MATERIALES es
            JOIN 
                logistica.TABLA_MATERIAL m 
            ON 
                es.Id_material = m.id_material
            JOIN 
                logistica.TABLA_USUARIOS u 
            ON 
                es.id_usuario = u.id_usuario
            JOIN 
                logistica.TABLA_USUARIOS ur 
            ON 
                es.id_usuario_receptor = ur.id_usuario
            WHERE 
                es.tipo_de_accion = 'ENTRADA_DE_MATERIAL'
                AND es.estado_entrada_salida = 'ACEPTADO'
            ORDER BY es.Codigo_Formulario DESC, es.Form_Log DESC, es.Fecha_Solicitud DESC;
        `);
        const entradas = entradasResult.rows;
        if (entradas.length === 0) {
            return res.status(404).json({ message: 'No se encontraron entradas de materiales.' });
        }
        const entradasAgrupadas = entradas.reduce((acc, entrada) => {
            const key = `${entrada.codigo_formulario}-${entrada.form_log}`;
            if (!acc[key]) {
                const numeroFormulario = entrada.codigo_formulario.match(/Nro_(\d+)/)?.[1] || '0';
                acc[key] = {
                    codigo_formulario: entrada.codigo_formulario,
                    form_log: entrada.form_log,
                    nombre_usuario: entrada.nombre_usuario,
                    nombre_usuario_receptor: entrada.nombre_usuario_receptor,
                    tipo_de_accion: entrada.tipo_de_accion,
                    fecha_solicitud: entrada.fecha_solicitud,
                    url_pdf: `https://wsilo.ine.gob.bo/api/pdf/formularioe/${numeroFormulario}`,
                    materiales: []
                };
            }
            acc[key].materiales.push({
                material: entrada.nombre_de_material,
                cantidad: entrada.cantidad_de_materiales,
                clasificacion: entrada.clasificacion,
                destino: entrada.destino
            });
            return acc;
        }, {});
        res.status(200).json(Object.values(entradasAgrupadas));
    } catch (error) {
        console.error('Error fetching material entries:', error.message);
        res.status(500).json({ message: 'Error del servidor' });
    }
};

    const getAllOutputs = async (req, res) => {
        try {
            const salidasResult = await pool.query(`
            SELECT 
                es.codigo_formulario,
                es.form_log,
                es.tipo_de_accion,
                es.fecha_solicitud, 
                es.cantidad_de_materiales, 
                es.clasificacion, 
                es.destino,
                es.motivo,
                es.id_material,
                CONCAT(u.nombres, ' ', u.ap_paterno, ' ', u.ap_materno) AS nombre_usuario,
                CONCAT(ur.nombres, ' ', ur.ap_paterno, ' ', ur.ap_materno) AS nombre_usuario_receptor,
                m.nombre_de_material,
                tm.tipo_de_material,  
                d.nombre_departamento AS nombre_departamento
            FROM 
                logistica.tabla_entrada_salida_de_materiales es
            JOIN 
                logistica.tabla_material m ON es.id_material = m.id_material
            JOIN 
                logistica.tabla_tipo_material tm ON m.id_tipo_de_material = tm.id_tipo_de_material
            JOIN 
                logistica.tabla_usuarios u ON es.id_usuario = u.id_usuario
            JOIN 
                logistica.tabla_usuarios ur ON es.id_usuario_receptor = ur.id_usuario
            JOIN 
                logistica.tabla_departamento d ON es.id_departamento = d.id_departamento
            WHERE 
                es.tipo_de_accion = 'SALIDA_DE_MATERIAL'
            ORDER BY 
                es.codigo_formulario DESC, es.form_log DESC, es.fecha_solicitud DESC;
            `);
            const salidas = salidasResult.rows;
            if (salidas.length === 0) {
            return res.status(404).json({ message: 'No se encontraron salidas de materiales.' });
            }
            const reingresosResult = await pool.query(`
            SELECT 
                re.codigo_formulario_predecesor AS codigo_salida,
                re.codigo_formulario AS codigo_reingreso,
                re.id_material,
                SUM(re.cantidad_de_materiales) AS cantidad_reingresada
            FROM 
                logistica.tabla_entrada_salida_de_materiales re
            WHERE 
                re.tipo_de_accion = 'REINGRESO_DE_MATERIAL'
            GROUP BY 
                re.codigo_formulario_predecesor, re.codigo_formulario, re.id_material
            `);
            const reingresos = reingresosResult.rows;
            const calcularReingresoTotal = (codigo_salida, id_material) => {
            const registros = reingresos.filter(
                r => r.codigo_salida === codigo_salida && r.id_material === id_material
            );
            if (registros.length === 0) return 0;
            return registros.reduce((sum, r) => sum + Number(r.cantidad_reingresada), 0);
            };
            const salidasAgrupadas = salidas.reduce((acc, salida) => {
            const key = `${salida.codigo_formulario}-${salida.form_log}`;
            if (!acc[key]) {
                const numeroFormulario = salida.codigo_formulario.match(/Nro_(\d+)/)?.[1] || '0';
                acc[key] = {
                codigo_formulario: salida.codigo_formulario,
                form_log: salida.form_log,
                nombre_usuario: salida.nombre_usuario,
                nombre_usuario_receptor: salida.nombre_usuario_receptor,
                tipo_de_accion: salida.tipo_de_accion,
                fecha_solicitud: salida.fecha_solicitud,
                nombre_departamento: salida.nombre_departamento,
                motivo: salida.motivo,
                url_pdf: `https://wsilo.ine.gob.bo/api/pdf/formularios/${numeroFormulario}`,
                materiales: [],
                reingresos_asociados: []
                };
            }
            const codigosAsociados = [
                ...new Set(
                reingresos
                    .filter(r => r.codigo_salida === salida.codigo_formulario)
                    .map(r => r.codigo_reingreso)
                )
            ];
            acc[key].reingresos_asociados = codigosAsociados.length > 0 ? codigosAsociados : [];
            const cantidadReingresada = calcularReingresoTotal(salida.codigo_formulario, salida.id_material);
            const cantidadDisponible = Math.max(salida.cantidad_de_materiales - cantidadReingresada, 0);
            const disponibleFinal =
                codigosAsociados.length === 0 ? salida.cantidad_de_materiales : cantidadDisponible;
            acc[key].materiales.push({
                id_material: salida.id_material,
                material: salida.nombre_de_material,
                tipo_de_material: salida.tipo_de_material,
                cantidad_original: salida.cantidad_de_materiales,
                cantidad_reingresada: cantidadReingresada,
                cantidad_disponible: disponibleFinal,
                clasificacion: salida.clasificacion,
                destino: salida.destino
            });
            return acc;
            }, {});
            res.status(200).json(Object.values(salidasAgrupadas));
        } catch (error) {
            console.error('Error fetching material outputs:', error.message);
            res.status(500).json({ message: 'Error del servidor' });
        }
    };



const createEntry = async (req, res) => {
    const { entradas } = req.body;
    if (!Array.isArray(entradas)) {
        return res.status(400).json({ message: 'El campo "entradas" debe ser un array.' });
    }
    try {
        await pool.query('BEGIN');
        const { rows: lastCodigoRows } = await pool.query(`
            SELECT MAX(
                CAST(SPLIT_PART(Codigo_Formulario, '_Nro_', 2) AS INT)
            ) AS last_num
            FROM logistica.TABLA_ENTRADA_SALIDA_DE_MATERIALES
            WHERE tipo_de_accion = 'ENTRADA_DE_MATERIAL'
        `);
        const nextNumero = (lastCodigoRows[0].last_num || 0) + 1;
        const nextCodigoEdm = `DCE-AGRO-LOG-IDM_Nro_${nextNumero.toString().padStart(2, '0')}`;
        const nextFormLog = "FORM_LOG_01";
        const results = [];
        for (const entrada of entradas) {
            const {
                id_usuario, id_usuario_receptor, id_tipo_de_material, id_material,
                cantidad_de_materiales, clasificacion, destino
            } = entrada;
            const tipoDeMaterial = Array.isArray(id_tipo_de_material) ? [0, ...id_tipo_de_material] : [0];
            if (!id_usuario || !id_usuario_receptor || !tipoDeMaterial || !id_material ||
                cantidad_de_materiales <= 0 || !clasificacion) {
                await pool.query('ROLLBACK');
                return res.status(400).json({ message: 'Todos los campos son requeridos y la cantidad debe ser mayor que cero.' });
            }
            const findUsuarioId = async (nombreCompleto) => {
                const nombresArray = nombreCompleto.split(' ');
                if (nombresArray.length < 2) {
                    await pool.query('ROLLBACK');
                    throw new Error('El nombre completo debe contener al menos dos nombres y apellidos.');
                }
                const nombres = nombresArray.slice(0, -2).join(' ');
                const [ap_materno, ap_paterno] = nombresArray.slice(-2);
                const usuarioResult = await pool.query(
                    'SELECT id_usuario FROM logistica.TABLA_USUARIOS WHERE nombres ILIKE $1 AND ap_materno = $2 AND ap_paterno = $3',
                    [nombres, ap_materno, ap_paterno]
                );
                if (usuarioResult.rowCount === 0) {
                    throw new Error(`Usuario con nombre completo "${nombreCompleto}" no encontrado.`);
                }
                return usuarioResult.rows[0].id_usuario;
            };
            let usuarioId;
            try {
                usuarioId = typeof id_usuario === 'string' ? await findUsuarioId(id_usuario) : id_usuario;
            } catch (error) {
                await pool.query('ROLLBACK');
                return res.status(400).json({ message: error.message });
            }
            let receptorId;
            try {
                receptorId = typeof id_usuario_receptor === 'string' ? await findUsuarioId(id_usuario_receptor) : id_usuario_receptor;
            } catch (error) {
                await pool.query('ROLLBACK');
                return res.status(400).json({ message: error.message });
            }
            let materialId;
            if (typeof id_material === 'string') {
                const materialResult = await pool.query(
                    'SELECT id_material FROM logistica.TABLA_MATERIAL WHERE nombre_de_material = $1',
                    [id_material]
                );
                if (materialResult.rowCount === 0) {
                    await pool.query('ROLLBACK');
                    return res.status(404).json({ message: `Material con nombre "${id_material}" no encontrado.` });
                }
                materialId = materialResult.rows[0].id_material;
            } else {
                materialId = id_material;
            }
            const validTipoDeMaterial = await pool.query(
                `SELECT id_tipo_de_material 
                    FROM logistica.TABLA_MATERIAL 
                    WHERE id_material = $1 AND id_tipo_de_material = ANY($2::int[])`,
                [materialId, tipoDeMaterial]
            );
            if (validTipoDeMaterial.rowCount === 0) {
                await pool.query('ROLLBACK');
                return res.status(400).json({
                    message: `El material con ID ${materialId} no pertenece a ninguno de los tipos de material especificados: ${tipoDeMaterial.join(', ')}.`
                });
            }
            const result = await pool.query(
                `INSERT INTO logistica.TABLA_ENTRADA_SALIDA_DE_MATERIALES 
                    (id_usuario, id_usuario_receptor, id_tipo_de_material, id_material, tipo_de_accion, 
                    Cantidad_de_materiales, clasificacion, Destino, Codigo_Formulario, Form_Log) 
                    VALUES ($1, $2, $3, $4, 'ENTRADA_DE_MATERIAL', $5, $6, $7, $8, $9) 
                 RETURNING *`,
                [usuarioId, receptorId, validTipoDeMaterial.rows[0].id_tipo_de_material, materialId, cantidad_de_materiales, clasificacion, destino, nextCodigoEdm, nextFormLog]
            );
            const entryWithPdf = {
                ...result.rows[0],
                pdf_url: `https://wsilo.ine.gob.bo/api/pdf/formularioe/${nextCodigoEdm.split('_').pop()}`
            };
            results.push(entryWithPdf);
        }
        await pool.query('COMMIT');
        res.status(201).json({
            message: 'Entradas de materiales registradas exitosamente',
            entradas: results
        });
    } catch (error) {
        await pool.query('ROLLBACK');
        console.error('Error al registrar las entradas de material:', error);
        res.status(500).json({ message: 'Error del servidor' });
    }
};


const createOutput = async (req, res) => {
    const { outputs } = req.body;
    if (!Array.isArray(outputs)) {
        return res.status(400).json({ message: 'El campo "outputs" debe ser un array.' });
    }
    try {
        await pool.query('BEGIN');
        const { rows: lastCodigoRows } = await pool.query(`
            SELECT MAX(
                CAST(SPLIT_PART(Codigo_Formulario, '_Nro_', 2) AS INT)
            ) AS last_num
            FROM logistica.TABLA_ENTRADA_SALIDA_DE_MATERIALES
            WHERE tipo_de_accion = 'SALIDA_DE_MATERIAL'
        `);
        const nextNumero = (lastCodigoRows[0].last_num || 0) + 1;
        const nextCodigoEdm = `DCE-AGRO-LOG-SDM_Nro_${nextNumero.toString().padStart(2, '0')}`;
        const nextFormLog = `FORM_LOG_02`;
        const results = [];
        for (const output of outputs) {
            const {
                id_usuario, id_usuario_receptor, id_tipo_de_material, id_material,
                cantidad_de_materiales, clasificacion, destino, id_departamento, motivo
            } = output;
            const tipoDeMaterial = Array.isArray(id_tipo_de_material) ? [0, ...id_tipo_de_material] : [0];
            if (!id_usuario || !id_usuario_receptor || !tipoDeMaterial || !id_material ||
                cantidad_de_materiales <= 0 || !clasificacion || !id_departamento || !motivo) {
                await pool.query('ROLLBACK');
                return res.status(400).json({ message: 'Todos los campos son requeridos y la cantidad debe ser mayor que cero.' });
            }
            const findUsuarioId = async (nombreCompleto) => {
                const nombresArray = nombreCompleto.split(' ');
                if (nombresArray.length < 2) {
                    await pool.query('ROLLBACK');
                    throw new Error('El nombre completo debe contener al menos dos nombres y apellidos.');
                }
                const nombres = nombresArray.slice(0, -2).join(' ');
                const [ap_materno, ap_paterno] = nombresArray.slice(-2);
                const usuarioResult = await pool.query(
                    'SELECT id_usuario FROM logistica.TABLA_USUARIOS WHERE nombres ILIKE $1 AND ap_materno = $2 AND ap_paterno = $3',
                    [nombres, ap_materno, ap_paterno]
                );
                if (usuarioResult.rowCount === 0) {
                    throw new Error(`Usuario con nombre completo "${nombreCompleto}" no encontrado.`);
                }
                return usuarioResult.rows[0].id_usuario;
            };
            let usuarioId;
            try {
                usuarioId = typeof id_usuario === 'string' ? await findUsuarioId(id_usuario) : id_usuario;
            } catch (error) {
                await pool.query('ROLLBACK');
                return res.status(400).json({ message: error.message });
            }
            let receptorId;
            try {
                receptorId = typeof id_usuario_receptor === 'string' ? await findUsuarioId(id_usuario_receptor) : id_usuario_receptor;
            } catch (error) {
                await pool.query('ROLLBACK');
                return res.status(400).json({ message: error.message });
            }
            let materialId;
            if (typeof id_material === 'string') {
                const materialResult = await pool.query(
                    'SELECT id_material FROM logistica.TABLA_MATERIAL WHERE nombre_de_material = $1',
                    [id_material]
                );
                if (materialResult.rowCount === 0) {
                    await pool.query('ROLLBACK');
                    return res.status(404).json({ message: `Material con nombre "${id_material}" no encontrado.` });
                }
                materialId = materialResult.rows[0].id_material;
            } else {
                materialId = id_material;
            }
            const validTipoDeMaterial = await pool.query(
                `SELECT id_tipo_de_material 
                    FROM logistica.TABLA_MATERIAL 
                    WHERE id_material = $1 AND id_tipo_de_material = ANY($2::int[])`,
                [materialId, tipoDeMaterial]
            );
            if (validTipoDeMaterial.rowCount === 0) {
                await pool.query('ROLLBACK');
                return res.status(400).json({
                    message: `El material con ID ${materialId} no pertenece a ninguno de los tipos de material especificados: ${tipoDeMaterial.join(', ')}.`
                });
            }
            const result = await pool.query(
                `INSERT INTO logistica.TABLA_ENTRADA_SALIDA_DE_MATERIALES 
                    (id_usuario, id_usuario_receptor, id_tipo_de_material, id_material, tipo_de_accion, 
                    Cantidad_de_materiales, clasificacion, Destino, Codigo_Formulario, Form_Log, id_departamento, motivo) 
                    VALUES ($1, $2, $3, $4, 'SALIDA_DE_MATERIAL', $5, $6, $7, $8, $9, $10, $11) 
                 RETURNING *`,  
                [
                    usuarioId, receptorId, validTipoDeMaterial.rows[0].id_tipo_de_material,
                    materialId, cantidad_de_materiales, clasificacion, destino,
                    nextCodigoEdm, nextFormLog, id_departamento, motivo
                ]
            );
            const entryWithPdf = {
                ...result.rows[0],
                pdf_url: `https://wsilo.ine.gob.bo/api/pdf/formularios/${nextCodigoEdm.split('_').pop()}`
            };
            results.push(entryWithPdf);
        }
        await pool.query('COMMIT');
        res.status(201).json({
            message: 'Salidas de materiales registradas exitosamente',
            outputs: results
        });
    } catch (error) {
        await pool.query('ROLLBACK');
        console.error('Error al registrar las salidas de material:', error);
        res.status(500).json({ message: 'Error del servidor' });
    }
};

const listarSalidasPorUsuario = async (req, res) => {
    const { id_usuario } = req.body;
    try {
        const { rows } = await pool.query(`
        SELECT 
            e.id_entrada_salida,
            e.fecha_solicitud,
            e.id_usuario AS id_emisor,
            e.id_usuario_receptor,
            m.nombre_de_material,
            e.cantidad_de_materiales,
            e.clasificacion,
            e.destino as descripcion,
            e.motivo,
            e.estado_entrada_salida,
            (ur.nombres || ' ' || ur.ap_paterno || ' ' || ur.ap_materno) AS nombre_emisor,
            (ue.nombres || ' ' || ue.ap_paterno || ' ' || ue.ap_materno) AS nombre_receptor
        FROM logistica.tabla_entrada_salida_de_materiales e
        JOIN logistica.tabla_material m ON m.id_material = e.id_material
        JOIN logistica.tabla_usuarios ur ON ur.id_usuario = e.id_usuario -- emisor
        JOIN logistica.tabla_usuarios ue ON ue.id_usuario = e.id_usuario_receptor -- receptor
        WHERE 
            e.id_usuario_receptor = $1
            AND e.tipo_de_accion = 'SALIDA_DE_MATERIAL'
            AND e.estado_entrada_salida = 'REVISION'
        ORDER BY nombre_emisor, e.fecha_solicitud DESC
        `, [id_usuario]);
        const agrupado = rows.reduce((acc, entrada) => {
        const key = entrada.nombre_emisor;
        if (!acc[key]) {
            acc[key] = {
            id_emisor: entrada.id_emisor,
            nombre_emisor: entrada.nombre_emisor,
            materiales: []
            };
        }
        acc[key].materiales.push({
            id_entrada_salida: entrada.id_entrada_salida,
            nombre_de_material: entrada.nombre_de_material,
            cantidad_de_materiales: entrada.cantidad_de_materiales,
            clasificacion: entrada.clasificacion,
            fecha_solicitud: entrada.fecha_solicitud,
            estado_entrada_salida: entrada.estado_entrada_salida,
            descripcion: entrada.descripcion,
            motivo: entrada.motivo
        });
        return acc;
        }, {});
        res.json(agrupado);
    } catch (error) {
        console.error('Error al obtener salidas en revisión:', error);
        res.status(500).json({ error: 'Error al obtener salidas en revisión' });
    }
};

    const confirmarSalidasDeMaterial = async (req, res) => {
        const { ids_aceptados = [], observaciones = [] } = req.body;
        if (!Array.isArray(ids_aceptados) || !Array.isArray(observaciones)) {
            return res.status(400).json({
            mensaje: 'Debes enviar arrays válidos: ids_aceptados y observaciones (con id_entrada_salida y observacion)'
            });
        }
        const client = await pool.connect();
        try {
            await client.query('BEGIN');
            let totalActualizados = 0;
            if (ids_aceptados.length > 0) {
                const { rowCount } = await client.query(
                    `UPDATE logistica.tabla_entrada_salida_de_materiales
                    SET estado_entrada_salida = 'ACEPTADO'
                    WHERE id_entrada_salida = ANY($1)
                    AND estado_entrada_salida = 'REVISION'`,
                    [ids_aceptados]
                );
                totalActualizados += rowCount;
            }
            for (const item of observaciones) {
            const { id_entrada_salida, observacion } = item;
            if (!id_entrada_salida || !observacion) {
                await client.query('ROLLBACK');
                return res.status(400).json({ mensaje: 'Cada observación debe tener id_entrada_salida y observacion' });
            }
            const result = await client.query(
                `UPDATE logistica.tabla_entrada_salida_de_materiales
                SET estado_entrada_salida = 'OBSERVADO',
                    observacion = $1
                WHERE id_entrada_salida = $2
                AND estado_entrada_salida = 'REVISION'`,
                [observacion, id_entrada_salida]
            );
            if (result.rowCount === 0) {
                await client.query('ROLLBACK');
                return res.status(404).json({
                mensaje: `No se pudo actualizar el ID ${id_entrada_salida}, posiblemente no está en estado REVISION`
                });
            }
            totalActualizados += result.rowCount;
            }
            await client.query('COMMIT');
            res.json({
            mensaje: `Se actualizaron ${totalActualizados} registros correctamente`,
            aceptados: ids_aceptados.length,
            observados: observaciones.length
            });
        } catch (error) {
            await client.query('ROLLBACK');
            console.error('Error al confirmar salidas de material:', error);
            res.status(500).json({ error: 'Error en la operación de confirmación' });
        } finally {
            client.release();
        }
    };

const listarObservacionesdelaConfirmacion = async (req, res) => {
    const client = await pool.connect();
    try {
        const result = await client.query(
            `SELECT
                es.id_entrada_salida,
                u.nombre || ' ' || u.apellido AS nombre_receptor,
                es.cantidad_de_material,
                m.nombre_material,
                es.observacion,
                es.fecha_entrada_salida
            FROM
                logistica.tabla_entrada_salida_de_materiales es
            JOIN
                seguridad.usuarios u ON u.id_usuario = es.id_usuario_receptor
            JOIN
                logistica.materiales m ON m.id_material = es.id_material
            WHERE
                es.estado_entrada_salida = 'OBSERVADO'
                AND LENGTH(TRIM(es.observacion)) > 0
            ORDER BY
                es.fecha_entrada_salida DESC`
        );
        res.json(result.rows);
    } catch (error) {
        console.error('Error al listar observaciones confirmadas:', error);
        res.status(500).json({ error: 'Error al obtener observaciones confirmadas' });
    } finally {
        client.release();
    }
};

const Reingreso_Materiales = async (req, res) => {
    const { materiales, codigo_formulario_predecesor } = req.body;
    if (!codigo_formulario_predecesor) {
        return res.status(400).json({ message: 'Debe enviar el código del formulario predecesor.' });
    }
    if (!materiales || !Array.isArray(materiales) || materiales.length === 0) {
        return res.status(400).json({ message: 'Debe enviar un array de materiales para reingreso.' });
    }
    const client = await pool.connect();
    try {
        await client.query('BEGIN');
        const depResult = await client.query(`
        SELECT id_departamento, id_usuario, id_usuario_receptor
        FROM logistica.tabla_entrada_salida_de_materiales 
        WHERE codigo_formulario = $1
        LIMIT 1
        `, [codigo_formulario_predecesor]);
        if (depResult.rows.length === 0) {
        throw new Error('No se encontró el formulario predecesor.');
        }
        const { id_departamento, id_usuario, id_usuario_receptor } = depResult.rows[0];
        const id_usuario_reingreso = id_usuario_receptor;
        const id_usuario_receptor_reingreso = id_usuario; 
        const lastCodeResult = await client.query(`
        SELECT codigo_formulario
        FROM logistica.tabla_entrada_salida_de_materiales
        WHERE codigo_formulario LIKE 'DCE-AGRO-LOG-RDM_Nro_%'
        ORDER BY fecha_de_creacion DESC
        LIMIT 1
        `);
        let nextNumber = 1;
        if (lastCodeResult.rows.length > 0) {
        const lastCode = lastCodeResult.rows[0].codigo_formulario;
        const match = lastCode.match(/RDM_Nro_(\d+)/);
        if (match) nextNumber = parseInt(match[1]) + 1;
        }
        const codigo_formulario = `DCE-AGRO-LOG-RDM_Nro_${nextNumber.toString().padStart(2, '0')}`;
        for (const mat of materiales) {
        const tipoResult = await client.query(`
            SELECT id_tipo_de_material 
            FROM logistica.tabla_material 
            WHERE id_material = $1
            LIMIT 1
        `, [mat.id_material]);
        const id_tipo_de_material = tipoResult.rows.length > 0 ? tipoResult.rows[0].id_tipo_de_material : null;
        if (!id_tipo_de_material) {
            throw new Error(`No se encontró el tipo de material para el material ID ${mat.id_material}`);
        }
        await client.query(`
            INSERT INTO logistica.tabla_entrada_salida_de_materiales (
            id_material,
            id_tipo_de_material,
            id_departamento,
            id_usuario,
            id_usuario_receptor,
            cantidad_de_materiales,
            clasificacion,
            tipo_de_accion,
            codigo_formulario,
            codigo_formulario_predecesor,
            form_log,
            motivo,
            estado_entrada_salida
            ) VALUES (
            $1, $2, $3, $4, $5, $6,
            UPPER(TRIM(COALESCE($7, 'BUENO'))),
            'REINGRESO_DE_MATERIAL',
            $8, $9,
            'FORM_LOG_03',
            $10,
            'ACEPTADO'
            )
        `, [
            mat.id_material,
            id_tipo_de_material,
            id_departamento,
            id_usuario_reingreso,
            id_usuario_receptor_reingreso,
            mat.cantidad_de_materiales,
            mat.clasificacion,
            codigo_formulario,
            codigo_formulario_predecesor,
            mat.motivo || null
        ]);
        }
        await client.query('COMMIT');
        return res.status(200).json({
        message: 'Reingreso registrado correctamente',
        codigo_formulario
        });
    } catch (error) {
        await client.query('ROLLBACK');
        console.error('Error en Reingreso_Materiales:', error);
        return res.status(500).json({ message: 'Error al registrar reingreso', error: error.message });
    } finally {
        client.release();
    }
};

module.exports = {
    getAllEntries,
    getAllOutputs,
    createEntry,
    createOutput,
    listarSalidasPorUsuario,
    confirmarSalidasDeMaterial,
    listarObservacionesdelaConfirmacion,
    Reingreso_Materiales
};
