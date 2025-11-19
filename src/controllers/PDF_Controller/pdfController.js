const fs = require('fs');
const path = require('path');
const pool = require('../../../db/db'); // Importa el pool de conexiones
const QRCode = require('qrcode');
const pdf = require('html-pdf');  // Importar la librería html-pdf
const ExcelJS = require('exceljs');

const getPDFEntrada = async (req, res) => {
    try {
        const { codigo } = req.params;
        if (!codigo) {
            return res.status(400).json({ message: 'Debe proporcionar un código para el formulario.' });
        }
        const query = `
            SELECT 
                esdm.codigo_formulario,
                esdm.Form_Log,
                TO_CHAR(esdm.Fecha_Solicitud, 'YYYY-MM-DD') AS fecha_solicitud,
                TO_CHAR(esdm.Fecha_Solicitud, 'HH24:MI:SS') AS hora_solicitud,
                esdm.estado_entrada_salida,
                esdm.id_usuario AS id_usuario_entrega,
                ue.nombres || ' ' || ue.ap_paterno || ' ' || ue.ap_materno AS nombre_entrega,
                c1.nombre_cargo AS cargo_entrega,
                a1.nombre_area AS area_entrega,
                ue.celular AS celular_entrega,
                ue.departamento AS departamento_entrega,
                esdm.id_usuario_receptor AS id_usuario_receptor,
                ur.nombres || ' ' || ur.ap_paterno || ' ' || ur.ap_materno AS nombre_receptor,
                c2.nombre_cargo AS cargo_receptor,
                a2.nombre_area AS area_receptor,
                ur.celular AS celular_receptor,
                ur.departamento AS departamento_receptor,
                SUM(esdm.cantidad_de_materiales) AS suma_total_materiales,
                json_agg(
                    json_build_object(
                        'codigo_de_material', m.codigo_de_material,
                        'nombre_de_material', m.nombre_de_material,
                        'destino', esdm.destino,
                        'motivo', esdm.motivo,
                        'cantidad_de_materiales', esdm.cantidad_de_materiales,
                        'clasificacion', esdm.clasificacion
                    )
                ) AS materiales
            FROM logistica.TABLA_ENTRADA_SALIDA_DE_MATERIALES esdm
            INNER JOIN logistica.TABLA_USUARIOS ue ON esdm.id_usuario = ue.id_usuario
            INNER JOIN logistica.TABLA_USUARIOS ur ON esdm.id_usuario_receptor = ur.id_usuario
            LEFT JOIN logistica.TABLA_CARGO c1 ON ue.id_cargo = c1.id_cargo
            LEFT JOIN logistica.TABLA_CARGO c2 ON ur.id_cargo = c2.id_cargo
            LEFT JOIN logistica.TABLA_AREA a1 ON ue.id_area = a1.id_area
            LEFT JOIN logistica.TABLA_AREA a2 ON ur.id_area = a2.id_area
            INNER JOIN logistica.TABLA_MATERIAL m ON esdm.id_material = m.id_material
            WHERE esdm.tipo_de_accion = 'ENTRADA_DE_MATERIAL'
            AND esdm.codigo_formulario LIKE $1
            GROUP BY 
                esdm.codigo_formulario,
                esdm.Fecha_Solicitud,
                esdm.Form_Log,
                esdm.estado_entrada_salida,
                esdm.id_usuario,
                ue.nombres, ue.ap_paterno, ue.ap_materno, c1.nombre_cargo, a1.nombre_area, ue.celular, ue.departamento,
                esdm.id_usuario_receptor,
                ur.nombres, ur.ap_paterno, ur.ap_materno, c2.nombre_cargo, a2.nombre_area, ur.celular, ur.departamento
            ORDER BY esdm.Fecha_Solicitud ASC;
        `;
        const values = [`DCE-AGRO-LOG-IDM_Nro_${codigo}%`];
        const result = await pool.query(query, values);
        if (result.rows.length === 0) {
            return res.status(404).json({ message: `No se encontraron registros con el código: ${codigo}.` });
        }
        const data = result.rows[0];
        const htmlPath = path.join(__dirname, '../../../PDF/entrada-pdf.html');
        const htmlTemplate = fs.readFileSync(htmlPath, 'utf-8');
        const logo1Base64 = convertirImagenesABase64(path.resolve(__dirname, "../../../PDF/img/LOGO_CENSO_1.png"));
        const logo2Base64 = convertirImagenesABase64(path.resolve(__dirname, "../../../PDF/img/LOGO_CENSO_2.jpeg"));
        let estadoColor = 'rgba(196, 196, 196, 1)'; // default
        if (data.estado_entrada_salida === 'ACEPTADO') estadoColor = 'rgba(40, 167, 70, 0.63)';
        else if (data.estado_entrada_salida === 'REVISION') estadoColor = 'rgba(231, 188, 60, 0.58)';
        else if (data.estado_entrada_salida === 'OBSERVADO') estadoColor = 'rgba(220, 53, 70, 0.59)';
        const renderedHtml = htmlTemplate
            .replace(/<%= codigo_formulario %>/g, data.codigo_formulario)
            .replace(/<%= estado_entrada_salida %>/g, data.estado_entrada_salida || 'SIN ESTADO')
            .replace(/<%= destino %>/g, data.destino || 'Sin destino')
            .replace(/<%= motivo %>/g, data.motivo || 'Sin motivo')
            .replace(/<%= estado_color %>/g, estadoColor)
            .replace(/<%= fecha_solicitud %>/g, data.fecha_solicitud)
            .replace(/<%= hora_solicitud %>/g, data.hora_solicitud)
            .replace(/<%= form_log %>/g, data.form_log || 'No disponible')
            .replace(/<%= nombre_entrega %>/g, data.nombre_entrega || 'No disponible')
            .replace(/<%= cargo_entrega %>/g, data.cargo_entrega || 'No disponible')
            .replace(/<%= area_entrega %>/g, data.area_entrega || 'No disponible')
            .replace(/<%= celular_entrega %>/g, data.celular_entrega || 'No disponible')
            .replace(/<%= departamento_entrega %>/g, data.departamento_entrega || 'No disponible')
            .replace(/<%= nombre_receptor %>/g, data.nombre_receptor || 'No disponible')
            .replace(/<%= cargo_receptor %>/g, data.cargo_receptor || 'No disponible')
            .replace(/<%= area_receptor %>/g, data.area_receptor || 'No disponible')
            .replace(/<%= celular_receptor %>/g, data.celular_receptor || 'No disponible')
            .replace(/{{ logo1Base64 }}/g, logo1Base64)
            .replace(/{{ logo2Base64 }}/g, logo2Base64)
            .replace(/<%= departamento_receptor %>/g, data.departamento_receptor || 'No disponible')
            .replace(/<%= materiales %>/g, data.materiales.map((material, index) => {
                return `
                <tr>
                    <td style="border-top: 1px solid #000000; border-bottom: 1px solid #000000; border-left: 1px solid #000000; border-right: 1px solid #000000" colspan=1 height="18" align="center" valign=middle>
                        <b><font face="Arial" style="font-size: 6px;" color="#000000">${index + 1}</font></b>
                    </td>
                    <td style="border-top: 1px solid #000000; border-bottom: 1px solid #000000; border-left: 1px solid #000000; border-right: 1px solid #000000" colspan=2 align="center" valign=middle bgcolor="#FFFFFF">
                        <b><font face="Arial" style="font-size: 6px;" color="#000000">${material.nombre_de_material}</font></b>
                    </td>
                    <td style="border-top: 1px solid #000000; border-bottom: 1px solid #000000; border-left: 1px solid #000000; border-right: 1px solid #000000" colspan=4 align="center" valign=middle bgcolor="#FFFFFF">
                        <b><font face="Arial" style="font-size: 6px;" color="#000000">${material.codigo_de_material}</font></b>
                    </td>
                    <td style="border-top: 1px solid #000000; border-bottom: 1px solid #000000; border-left: 1px solid #000000; border-right: 1px solid #000000" colspan=3 align="center" valign=middle bgcolor="#FFFFFF">
                        <b><font face="Arial" style="font-size: 6px;">${material.destino || 'Sin motivo'}</font></b>
                    </td>
                    <td style="border-top: 1px solid #000000; border-bottom: 1px solid #000000; border-left: 1px solid #000000; border-right: 1px solid #000000" colspan=5 align="center" valign=middle bgcolor="#FFFFFF">
                        <b><font face="Arial" style="font-size: 6px;">${material.cantidad_de_materiales}</font></b>
                    </td>
                    <td style="border-top: 1px solid #000000; border-bottom: 1px solid #000000; border-left: 1px solid #000000; border-right: 1px solid #000000" colspan=2 align="center" valign=middle bgcolor="#FFFFFF">
                        <b><font face="Arial" style="font-size: 6px;">${material.clasificacion === 'BUENO' ? 'X' : ''}</font></b>
                    </td>
                    <td style="border-top: 1px solid #000000; border-bottom: 1px solid #000000; border-left: 1px solid #000000; border-right: 1px solid #000000" colspan=2 align="center" valign=middle bgcolor="#FFFFFF">
                        <b><font face="Arial" style="font-size: 6px;">${material.clasificacion === 'REGULAR' ? 'X' : ''}</font></b>
                    </td>
                    <td style="border-top: 1px solid #000000; border-bottom: 1px solid #000000; border-left: 1px solid #000000; border-right: 1px solid #000000" colspan=2 align="center" valign=middle bgcolor="#FFFFFF">
                        <b><font face="Arial" style="font-size: 6px;">${material.clasificacion === 'MALO' ? 'X' : ''}</font></b>
                    </td>
                </tr>
                `;
            }).join(''))
        const options = {
            format: 'A4',
            orientation: 'portrait',
            border: {
                top: '10mm',          
                right: '10mm',        
                bottom: '10mm',       
                left: '10mm'          
            },
            base: 'file://' + path.join(__dirname, '../../../PDF/')
        };
        pdf.create(renderedHtml, options).toFile('./pdfs/entrada.pdf', (err, result) => {
            if (err) {
                console.error('Error al generar el PDF:', err);
                return res.status(500).json({ message: 'Error al generar el PDF' });
            }
            console.log('PDF generado exitosamente:', result.filename);
                    const nombreArchivo = `Entrada_de_material_${codigo}.pdf`; 
            res.download(result.filename, nombreArchivo, (err) => {
                if (err) {
                    console.error('Error al enviar el archivo:', err);
                    res.status(500).json({ message: 'Error al enviar el PDF' });
                }
            });
        });
        
    } catch (error) {
        console.error('Error al obtener datos de entrada de materiales:', error);
        res.status(500).json({ message: 'Error del servidor' });
    }
};

const getPDFSalida = async (req, res) => {
    try {
        const { codigo } = req.params;
        if (!codigo) {
            return res.status(400).json({ message: 'Debe proporcionar un código para el formulario.' });
        }
        const query = `
                SELECT 
                esdm.codigo_formulario,
                esdm.Form_Log,
                TO_CHAR(esdm.Fecha_Solicitud, 'YYYY-MM-DD') AS fecha_solicitud,
                TO_CHAR(esdm.Fecha_Solicitud, 'HH24:MI:SS') AS hora_solicitud,
                esdm.estado_entrada_salida,
                esdm.id_usuario AS id_usuario_entrega,
                ue.nombres || ' ' || ue.ap_paterno || ' ' || ue.ap_materno AS nombre_entrega,
                c1.nombre_cargo AS cargo_entrega,
                a1.nombre_area AS area_entrega,
                ue.celular AS celular_entrega,
                ue.departamento AS departamento_entrega,
                esdm.id_usuario_receptor AS id_usuario_receptor,
                ur.nombres || ' ' || ur.ap_paterno || ' ' || ur.ap_materno AS nombre_receptor,
                c2.nombre_cargo AS cargo_receptor,
                a2.nombre_area AS area_receptor,
                ur.celular AS celular_receptor,
                ur.departamento AS departamento_receptor,
                SUM(esdm.cantidad_de_materiales) AS suma_total_materiales,
                json_agg(
                    json_build_object(
                        'codigo_de_material', m.codigo_de_material,
                        'nombre_de_material', m.nombre_de_material,
                        'destino', esdm.destino,
                        'motivo', esdm.motivo,
                        'cantidad_de_materiales', esdm.cantidad_de_materiales,
                        'clasificacion', esdm.clasificacion
                    )
                ) AS materiales
            FROM logistica.TABLA_ENTRADA_SALIDA_DE_MATERIALES esdm
            INNER JOIN logistica.TABLA_USUARIOS ue ON esdm.id_usuario = ue.id_usuario
            INNER JOIN logistica.TABLA_USUARIOS ur ON esdm.id_usuario_receptor = ur.id_usuario
            LEFT JOIN logistica.TABLA_CARGO c1 ON ue.id_cargo = c1.id_cargo
            LEFT JOIN logistica.TABLA_CARGO c2 ON ur.id_cargo = c2.id_cargo
            LEFT JOIN logistica.TABLA_AREA a1 ON ue.id_area = a1.id_area
            LEFT JOIN logistica.TABLA_AREA a2 ON ur.id_area = a2.id_area
            INNER JOIN logistica.TABLA_MATERIAL m ON esdm.id_material = m.id_material
            WHERE esdm.tipo_de_accion = 'SALIDA_DE_MATERIAL'
            AND esdm.codigo_formulario LIKE $1
            GROUP BY 
                esdm.codigo_formulario,
                esdm.Fecha_Solicitud,
                esdm.Form_Log,
                esdm.estado_entrada_salida,
                esdm.id_usuario,
                ue.nombres, ue.ap_paterno, ue.ap_materno, c1.nombre_cargo, a1.nombre_area, ue.celular, ue.departamento,
                esdm.id_usuario_receptor,
                ur.nombres, ur.ap_paterno, ur.ap_materno, c2.nombre_cargo, a2.nombre_area, ur.celular, ur.departamento
            ORDER BY esdm.Fecha_Solicitud ASC;
        `;
        const values = [`DCE-AGRO-LOG-SDM_Nro_${codigo}%`];
        const result = await pool.query(query, values);
        if (result.rows.length === 0) {
            return res.status(404).json({ message: `No se encontraron registros con el código: ${codigo}.` });
        }
        const data = result.rows[0];
        const htmlPath = path.join(__dirname, '../../../PDF/salida-pdf.html');
        const htmlTemplate = fs.readFileSync(htmlPath, 'utf-8');
        const logo1Base64 = convertirImagenesABase64(path.resolve(__dirname, "../../../PDF/img/LOGO_CENSO_1.png"));
        const logo2Base64 = convertirImagenesABase64(path.resolve(__dirname, "../../../PDF/img/LOGO_CENSO_2.jpeg"));
        let estadoColor = 'rgba(196, 196, 196, 1)'; // default
        if (data.estado_entrada_salida === 'ACEPTADO') estadoColor = 'rgba(40, 167, 70, 0.63)';
        else if (data.estado_entrada_salida === 'REVISION') estadoColor = 'rgba(231, 188, 60, 0.58)';
        else if (data.estado_entrada_salida === 'OBSERVADO') estadoColor = 'rgba(220, 53, 70, 0.59)';

        const renderedHtml = htmlTemplate
            .replace(/<%= codigo_formulario %>/g, data.codigo_formulario)
            .replace(/<%= estado_entrada_salida %>/g, data.estado_entrada_salida || 'SIN ESTADO')
            .replace(/<%= estado_color %>/g, estadoColor)
            .replace(/<%= destino %>/g, data.destino || 'Sin destino')
            .replace(/<%= motivo %>/g, data.motivo || 'Sin motivo')
            .replace(/<%= fecha_solicitud %>/g, data.fecha_solicitud)
            .replace(/<%= hora_solicitud %>/g, data.hora_solicitud)
            .replace(/<%= form_log %>/g, data.form_log || 'No disponible')
            .replace(/<%= nombre_entrega %>/g, data.nombre_entrega || 'No disponible')
            .replace(/<%= cargo_entrega %>/g, data.cargo_entrega || 'No disponible')
            .replace(/<%= area_entrega %>/g, data.area_entrega || 'No disponible')
            .replace(/<%= celular_entrega %>/g, data.celular_entrega || 'No disponible')
            .replace(/<%= suma_total %>/g, data.suma_total_materiales || 0) 
            .replace(/<%= departamento_entrega %>/g, data.departamento_entrega || 'No disponible')
            .replace(/<%= nombre_receptor %>/g, data.nombre_receptor || 'No disponible')
            .replace(/<%= cargo_receptor %>/g, data.cargo_receptor || 'No disponible')
            .replace(/{{ logo1Base64 }}/g, logo1Base64)
            .replace(/{{ logo2Base64 }}/g, logo2Base64)
            .replace(/<%= area_receptor %>/g, data.area_receptor || 'No disponible')
            .replace(/<%= celular_receptor %>/g, data.celular_receptor || 'No disponible')
            .replace(/<%= departamento_receptor %>/g, data.departamento_receptor || 'No disponible')
            .replace(/<%= materiales %>/g, data.materiales.map((material, index) => {
                return `
                <tr>
                    <td style="border-top: 1px solid #000000; border-bottom: 1px solid #000000; border-left: 1px solid #000000; border-right: 1px solid #000000" colspan=1 height="18" align="center" valign=middle>
                        <b><font face="Arial" style="font-size: 6px;" color="#000000">${index + 1}</font></b>
                    </td>
                    <td style="border-top: 1px solid #000000; border-bottom: 1px solid #000000; border-left: 1px solid #000000; border-right: 1px solid #000000" colspan=2 align="center" valign=middle bgcolor="#FFFFFF">
                        <b><font face="Arial" style="font-size: 6px;" color="#000000">${material.nombre_de_material}</font></b>
                    </td>
                    <td style="border-top: 1px solid #000000; border-bottom: 1px solid #000000; border-left: 1px solid #000000; border-right: 1px solid #000000" colspan=4 align="center" valign=middle bgcolor="#FFFFFF">
                        <b><font face="Arial" style="font-size: 6px;" color="#000000">${material.codigo_de_material}</font></b>
                    </td>
                    <td style="border-top: 1px solid #000000; border-bottom: 1px solid #000000; border-left: 1px solid #000000; border-right: 1px solid #000000" colspan=3 align="center" valign=middle bgcolor="#FFFFFF">
                        <b><font face="Arial" style="font-size: 6px;">${material.motivo || 'Sin motivo'}</font></b>
                    </td>
                    <td style="border-top: 1px solid #000000; border-bottom: 1px solid #000000; border-left: 1px solid #000000; border-right: 1px solid #000000" colspan=5 align="center" valign=middle bgcolor="#FFFFFF">
                        <b><font face="Arial" style="font-size: 6px;">${material.cantidad_de_materiales}</font></b>
                    </td>
                    <td style="border-top: 1px solid #000000; border-bottom: 1px solid #000000; border-left: 1px solid #000000; border-right: 1px solid #000000" colspan=2 align="center" valign=middle bgcolor="#FFFFFF">
                        <b><font face="Arial" style="font-size: 6px;">${material.clasificacion === 'BUENO' ? 'X' : ''}</font></b>
                    </td>
                    <td style="border-top: 1px solid #000000; border-bottom: 1px solid #000000; border-left: 1px solid #000000; border-right: 1px solid #000000" colspan=2 align="center" valign=middle bgcolor="#FFFFFF">
                        <b><font face="Arial" style="font-size: 6px;">${material.clasificacion === 'REGULAR' ? 'X' : ''}</font></b>
                    </td>
                    <td style="border-top: 1px solid #000000; border-bottom: 1px solid #000000; border-left: 1px solid #000000; border-right: 1px solid #000000" colspan=2 align="center" valign=middle bgcolor="#FFFFFF">
                        <b><font face="Arial" style="font-size: 6px;">${material.clasificacion === 'MALO' ? 'X' : ''}</font></b>
                    </td>
                </tr>
                `;
            }).join(''))
        const options = {
            format: 'A4',
            orientation: 'portrait',
            border: {
                top: '10mm',          
                right: '10mm',        
                bottom: '10mm',       
                left: '10mm'          
            },
            base: 'file://' + path.join(__dirname, '../../../PDF/')
        };
        pdf.create(renderedHtml, options).toFile('./pdfs/salida.pdf', (err, result) => {
            if (err) {
                console.error('Error al generar el PDF:', err);
                return res.status(500).json({ message: 'Error al generar el PDF' });
            }
            console.log('PDF generado exitosamente:', result.filename);
                    const nombreArchivo = `Salida_de_material_${codigo}.pdf`; 
            res.download(result.filename, nombreArchivo, (err) => {
                if (err) {
                    console.error('Error al enviar el archivo:', err);
                    res.status(500).json({ message: 'Error al enviar el PDF' });
                }
            });
        });
    } catch (error) {
        console.error('Error al obtener datos de salida de materiales:', error);
        res.status(500).json({ message: 'Error del servidor' });
    }
};

const getPDFReingreso = async (req, res) => {
    try {
        const { codigo } = req.params;
        if (!codigo) {
            return res.status(400).json({ message: 'Debe proporcionar un código para el formulario.' });
        }
        const query = `
                SELECT 
                esdm.codigo_formulario,
                esdm.Form_Log,
                TO_CHAR(esdm.Fecha_Solicitud, 'YYYY-MM-DD') AS fecha_solicitud,
                TO_CHAR(esdm.Fecha_Solicitud, 'HH24:MI:SS') AS hora_solicitud,
                esdm.estado_entrada_salida,
                esdm.id_usuario AS id_usuario_entrega,
                ue.nombres || ' ' || ue.ap_paterno || ' ' || ue.ap_materno AS nombre_entrega,
                c1.nombre_cargo AS cargo_entrega,
                a1.nombre_area AS area_entrega,
                ue.celular AS celular_entrega,
                ue.departamento AS departamento_entrega,
                esdm.id_usuario_receptor AS id_usuario_receptor,
                ur.nombres || ' ' || ur.ap_paterno || ' ' || ur.ap_materno AS nombre_receptor,
                c2.nombre_cargo AS cargo_receptor,
                a2.nombre_area AS area_receptor,
                ur.celular AS celular_receptor,
                ur.departamento AS departamento_receptor,
                SUM(esdm.cantidad_de_materiales) AS suma_total_materiales,
                json_agg(
                    json_build_object(
                        'codigo_de_material', m.codigo_de_material,
                        'nombre_de_material', m.nombre_de_material,
                        'destino', esdm.destino,
                        'motivo', esdm.motivo,
                        'cantidad_de_materiales', esdm.cantidad_de_materiales,
                        'clasificacion', esdm.clasificacion
                    )
                ) AS materiales
            FROM logistica.TABLA_ENTRADA_SALIDA_DE_MATERIALES esdm
            INNER JOIN logistica.TABLA_USUARIOS ue ON esdm.id_usuario = ue.id_usuario
            INNER JOIN logistica.TABLA_USUARIOS ur ON esdm.id_usuario_receptor = ur.id_usuario
            LEFT JOIN logistica.TABLA_CARGO c1 ON ue.id_cargo = c1.id_cargo
            LEFT JOIN logistica.TABLA_CARGO c2 ON ur.id_cargo = c2.id_cargo
            LEFT JOIN logistica.TABLA_AREA a1 ON ue.id_area = a1.id_area
            LEFT JOIN logistica.TABLA_AREA a2 ON ur.id_area = a2.id_area
            INNER JOIN logistica.TABLA_MATERIAL m ON esdm.id_material = m.id_material
            WHERE esdm.tipo_de_accion = 'REINGRESO_DE_MATERIAL'
            AND esdm.codigo_formulario LIKE $1
            GROUP BY 
                esdm.codigo_formulario,
                esdm.Fecha_Solicitud,
                esdm.Form_Log,
                esdm.estado_entrada_salida,
                esdm.id_usuario,
                ue.nombres, ue.ap_paterno, ue.ap_materno, c1.nombre_cargo, a1.nombre_area, ue.celular, ue.departamento,
                esdm.id_usuario_receptor,
                ur.nombres, ur.ap_paterno, ur.ap_materno, c2.nombre_cargo, a2.nombre_area, ur.celular, ur.departamento
            ORDER BY esdm.Fecha_Solicitud ASC;
        `;
        const values = [`DCE-AGRO-LOG-RDM_Nro_${codigo}%`];
        const result = await pool.query(query, values);
        if (result.rows.length === 0) {
            return res.status(404).json({ message: `No se encontraron registros con el código: ${codigo}.` });
        }
        const data = result.rows[0];
        const htmlPath = path.join(__dirname, '../../../PDF/reingreso.html');
        const htmlTemplate = fs.readFileSync(htmlPath, 'utf-8');
        const logo1Base64 = convertirImagenesABase64(path.resolve(__dirname, "../../../PDF/img/LOGO_CENSO_1.png"));
        const logo2Base64 = convertirImagenesABase64(path.resolve(__dirname, "../../../PDF/img/LOGO_CENSO_2.jpeg"));
        let estadoColor = 'rgba(196, 196, 196, 1)'; // default
        if (data.estado_entrada_salida === 'ACEPTADO') estadoColor = 'rgba(40, 167, 70, 0.63)';
        else if (data.estado_entrada_salida === 'REVISION') estadoColor = 'rgba(231, 188, 60, 0.58)';
        else if (data.estado_entrada_salida === 'OBSERVADO') estadoColor = 'rgba(220, 53, 70, 0.59)';

        const renderedHtml = htmlTemplate
            .replace(/<%= codigo_formulario %>/g, data.codigo_formulario)
            .replace(/<%= estado_entrada_salida %>/g, data.estado_entrada_salida || 'SIN ESTADO')
            .replace(/<%= estado_color %>/g, estadoColor)
            .replace(/<%= destino %>/g, data.destino || 'Sin destino')
            .replace(/<%= motivo %>/g, data.motivo || 'Sin motivo')
            .replace(/<%= fecha_solicitud %>/g, data.fecha_solicitud)
            .replace(/<%= hora_solicitud %>/g, data.hora_solicitud)
            .replace(/<%= form_log %>/g, data.form_log || 'No disponible')
            .replace(/<%= nombre_entrega %>/g, data.nombre_entrega || 'No disponible')
            .replace(/<%= cargo_entrega %>/g, data.cargo_entrega || 'No disponible')
            .replace(/<%= area_entrega %>/g, data.area_entrega || 'No disponible')
            .replace(/<%= celular_entrega %>/g, data.celular_entrega || 'No disponible')
            .replace(/<%= suma_total %>/g, data.suma_total_materiales || 0) 
            .replace(/<%= departamento_entrega %>/g, data.departamento_entrega || 'No disponible')
            .replace(/<%= nombre_receptor %>/g, data.nombre_receptor || 'No disponible')
            .replace(/<%= cargo_receptor %>/g, data.cargo_receptor || 'No disponible')
            .replace(/{{ logo1Base64 }}/g, logo1Base64)
            .replace(/{{ logo2Base64 }}/g, logo2Base64)
            .replace(/<%= area_receptor %>/g, data.area_receptor || 'No disponible')
            .replace(/<%= celular_receptor %>/g, data.celular_receptor || 'No disponible')
            .replace(/<%= departamento_receptor %>/g, data.departamento_receptor || 'No disponible')
            .replace(/<%= materiales %>/g, data.materiales.map((material, index) => {
                return `
                <tr>
                    <td style="border-top: 1px solid #000000; border-bottom: 1px solid #000000; border-left: 1px solid #000000; border-right: 1px solid #000000" colspan=1 height="18" align="center" valign=middle>
                        <b><font face="Arial" style="font-size: 6px;" color="#000000">${index + 1}</font></b>
                    </td>
                    <td style="border-top: 1px solid #000000; border-bottom: 1px solid #000000; border-left: 1px solid #000000; border-right: 1px solid #000000" colspan=2 align="center" valign=middle bgcolor="#FFFFFF">
                        <b><font face="Arial" style="font-size: 6px;" color="#000000">${material.nombre_de_material}</font></b>
                    </td>
                    <td style="border-top: 1px solid #000000; border-bottom: 1px solid #000000; border-left: 1px solid #000000; border-right: 1px solid #000000" colspan=4 align="center" valign=middle bgcolor="#FFFFFF">
                        <b><font face="Arial" style="font-size: 6px;" color="#000000">${material.codigo_de_material}</font></b>
                    </td>
                    <td style="border-top: 1px solid #000000; border-bottom: 1px solid #000000; border-left: 1px solid #000000; border-right: 1px solid #000000" colspan=3 align="center" valign=middle bgcolor="#FFFFFF">
                        <b><font face="Arial" style="font-size: 6px;">${material.motivo || 'Sin motivo'}</font></b>
                    </td>
                    <td style="border-top: 1px solid #000000; border-bottom: 1px solid #000000; border-left: 1px solid #000000; border-right: 1px solid #000000" colspan=5 align="center" valign=middle bgcolor="#FFFFFF">
                        <b><font face="Arial" style="font-size: 6px;">${material.cantidad_de_materiales}</font></b>
                    </td>
                    <td style="border-top: 1px solid #000000; border-bottom: 1px solid #000000; border-left: 1px solid #000000; border-right: 1px solid #000000" colspan=2 align="center" valign=middle bgcolor="#FFFFFF">
                        <b><font face="Arial" style="font-size: 6px;">${material.clasificacion === 'BUENO' ? 'X' : ''}</font></b>
                    </td>
                    <td style="border-top: 1px solid #000000; border-bottom: 1px solid #000000; border-left: 1px solid #000000; border-right: 1px solid #000000" colspan=2 align="center" valign=middle bgcolor="#FFFFFF">
                        <b><font face="Arial" style="font-size: 6px;">${material.clasificacion === 'REGULAR' ? 'X' : ''}</font></b>
                    </td>
                    <td style="border-top: 1px solid #000000; border-bottom: 1px solid #000000; border-left: 1px solid #000000; border-right: 1px solid #000000" colspan=2 align="center" valign=middle bgcolor="#FFFFFF">
                        <b><font face="Arial" style="font-size: 6px;">${material.clasificacion === 'MALO' ? 'X' : ''}</font></b>
                    </td>
                </tr>
                `;
            }).join(''))
        const options = {
            format: 'A4',
            orientation: 'portrait',
            border: {
                top: '10mm',          
                right: '10mm',        
                bottom: '10mm',       
                left: '10mm'          
            },
            base: 'file://' + path.join(__dirname, '../../../PDF/')
        };
        pdf.create(renderedHtml, options).toFile('./pdfs/reingreso.pdf', (err, result) => {
            if (err) {
                console.error('Error al generar el PDF:', err);
                return res.status(500).json({ message: 'Error al generar el PDF' });
            }
            console.log('PDF generado exitosamente:', result.filename);
                    const nombreArchivo = `Reingreso_de_material_${codigo}.pdf`; 
            res.download(result.filename, nombreArchivo, (err) => {
                if (err) {
                    console.error('Error al enviar el archivo:', err);
                    res.status(500).json({ message: 'Error al enviar el PDF' });
                }
            });
        });
    } catch (error) {
        console.error('Error al obtener datos de salida de materiales:', error);
        res.status(500).json({ message: 'Error del servidor' });
    }
};

const getPDFDespacho = async (req, res) => {
    try {
        const { codigo } = req.params;
        if (!codigo) {
            return res.status(400).json({ message: 'Debe proporcionar un código para el formulario.' });
        }

        const query = `
        SELECT 
            d.id_despacho,
            d.codigo_formulario,
            d.form_log,
            d.id_departamento,
            d.id_municipio,
            d.id_usuario,
            d.fecha_envio,
            d.nro_cajas,
            dep.Nombre_departamento AS nombre_departamento,
            mun.Nombre_municipio AS nombre_municipio,
            CONCAT(u.nombres, ' ', u.ap_paterno, ' ', u.ap_materno) AS nombre_usuario,
            SUM(dd.cantidad_de_materiales_enviados_total) AS suma_total,
            json_agg(
                json_build_object(
                    'codigo_de_material', m.codigo_de_material,
                    'nombre_de_material', m.nombre_de_material,
                    'cantidad_de_materiales', dd.cantidad_de_materiales_enviados_total,
                    'estado_de_los_materiales', dd.estado_de_los_materiales,
                    'nombre_caja', c.nombre_caja 

                )
            ) AS materiales
        FROM 
            logistica.TABLA_DESPACHO d
        LEFT JOIN 
            logistica.TABLA_CAJA c ON d.id_despacho = c.id_despacho
        LEFT JOIN 
            logistica.TABLA_DESPACHO_DETALLE dd ON c.id_caja = dd.id_caja
        LEFT JOIN  
            logistica.TABLA_MATERIAL m ON dd.id_material = m.id_material
        LEFT JOIN 
            logistica.TABLA_DEPARTAMENTO dep ON d.id_departamento = dep.Id_Departamento
        LEFT JOIN 
            logistica.TABLA_MUNICIPIO mun ON d.id_municipio = mun.Id_Municipio
        LEFT JOIN 
            logistica.TABLA_USUARIOS u ON d.id_usuario = u.id_usuario
        WHERE 
            d.codigo_formulario LIKE $1
        GROUP BY 
            d.id_despacho, d.codigo_formulario, d.form_log, d.id_departamento, d.id_municipio, d.id_usuario, 
            d.fecha_envio, d.nro_cajas, dep.Nombre_departamento, mun.Nombre_municipio, u.nombres, u.ap_paterno, u.ap_materno
        ORDER BY 
            d.fecha_envio DESC;
    `;
    const values = [`DCE-AGRO-LOG-EDM_Nro_${codigo}%`];
    const result = await pool.query(query, values);
    if (result.rows.length === 0) {
        return res.status(404).json({ message: `No se encontraron registros con el código: ${codigo}.` });
    }
        const data = result.rows[0]; 
        const htmlPath = path.join(__dirname, '../../../PDF/despacho-pdf.html');
        const htmlTemplate = fs.readFileSync(htmlPath, 'utf-8');
        const materiales = Array.isArray(data.materiales) ? data.materiales : [];        
        const logo1Base64 = convertirImagenesABase64(path.resolve(__dirname, "../../../PDF/img/LOGO_CENSO_1.png"));
        const logo2Base64 = convertirImagenesABase64(path.resolve(__dirname, "../../../PDF/img/LOGO_CENSO_2.jpeg"));
        const renderedHtml = htmlTemplate
        .replace(/<%= codigo_formulario %>/g, data.codigo_formulario)
        .replace(/<%= form_log %>/g, data.form_log)
        .replace(/<%= nombre_departamento %>/g, data.nombre_departamento)
        .replace(/<%= nombre_municipio %>/g, data.nombre_municipio)
        .replace(/<%= nombre_usuario %>/g, data.nombre_usuario)
        .replace(/<%= fecha_envio %>/g, new Date(data.fecha_envio).toLocaleDateString('es-ES'))  
        .replace(/<%= nro_cajas %>/g, data.nro_cajas)
        .replace(/<%= suma_total %>/g, data.suma_total)
        .replace(/{{ logo1Base64 }}/g, logo1Base64)
        .replace(/{{ logo2Base64 }}/g, logo2Base64)
        .replace(/<%= materiales %>/g, materiales.map((material, index) => {
        return `
            <tr>
                <td style="border-top: 1px solid #000000; border-bottom: 1px solid #000000; border-left: 1px solid #000000; border-right: 1px solid #000000" colspan=1 height="18" align="center" valign=middle>
                    <b><font face="Arial" style="font-size: 6px;" color="#000000">${index + 1}</font></b>
                </td>   
                <td style="border-top: 1px solid #000000; border-bottom: 1px solid #000000; border-left: 1px solid #000000; border-right: 1px solid #000000" colspan=2 align="center" valign=middle bgcolor="#FFFFFF">
                    <b><font face="Arial" style="font-size: 6px;" color="#000000">${material.codigo_de_material}</font></b>
                </td>
                <td style="border-top: 1px solid #000000; border-bottom: 1px solid #000000; border-left: 1px solid #000000; border-right: 1px solid #000000" colspan=4 align="center" valign=middle bgcolor="#FFFFFF">
                    <b><font face="Arial" style="font-size: 6px;">${material.nombre_de_material}</font></b>
                </td>
                <td style="border-top: 1px solid #000000; border-bottom: 1px solid #000000; border-left: 1px solid #000000; border-right: 1px solid #000000" colspan=1 align="center" valign=middle bgcolor="#FFFFFF">
                    <b><font face="Arial" style="font-size: 6px;">${material.nombre_caja}</font></b>
                </td>
                <td style="border-top: 1px solid #000000; border-bottom: 1px solid #000000; border-left: 1px solid #000000; border-right: 1px solid #000000" colspan=1 align="center" valign=middle bgcolor="#FFFFFF">
                    <b><font face="Arial" style="font-size: 6px;">${material.cantidad_de_materiales}</font></b>
                </td>
                <td style="border-top: 1px solid #000000; border-bottom: 1px solid #000000; border-left: 1px solid #000000; border-right: 1px solid #000000" colspan=1 align="center" valign=middle bgcolor="#FFFFFF">
                    <b><font face="Arial" style="font-size: 6px;">${material.estado_de_los_materiales === 'Bueno' ? 'X' : ''}</font></b>
                </td>
                <td style="border-top: 1px solid #000000; border-bottom: 1px solid #000000; border-left: 1px solid #000000; border-right: 1px solid #000000" colspan=1 align="center" valign=middle bgcolor="#FFFFFF">
                    <b><font face="Arial" style="font-size: 6px;">${material.estado_de_los_materiales === 'Regular' ? 'X' : ''}</font></b>
                </td>
            </tr>
        `;
    }).join(''));
    const options = {
        format: 'A4',
        orientation: 'portrait',
        border: {
            top: '10mm',
            right: '10mm',
            bottom: '10mm',
            left: '10mm'
        },
        base: 'file://' + path.join(__dirname, '../../../PDF/')
    };
    pdf.create(renderedHtml, options).toFile('./pdfs/despacho.pdf', (err, result) => {
        if (err) {
            console.error('Error al generar el PDF:', err);
            return res.status(500).json({ message: 'Error al generar el PDF' });
        }
        console.log('PDF generado exitosamente:', result.filename);
            const fechaActual = new Date();
        const dia = String(fechaActual.getDate()).padStart(2, '0');
        const mes = String(fechaActual.getMonth() + 1).padStart(2, '0'); 
        const anio = fechaActual.getFullYear();
        const fechaFormateada = `${dia}-${mes}-${anio}`;
        const nombreArchivo = `Despacho_de_material_${codigo}_${fechaFormateada}.pdf`;
        res.download(result.filename, nombreArchivo, (err) => {
            if (err) {
                console.error('Error al enviar el archivo:', err);
                res.status(500).json({ message: 'Error al enviar el PDF' });
            }
        });
    });
    } catch (error) {
        console.error('Error al obtener datos de despacho de materiales:', error);
        res.status(500).json({ message: 'Error del servidor' });
    }
};

    const convertirImagenesABase64 = (ruta) => {
        try {
            const imagen = fs.readFileSync(ruta);
            return `data:image/${path.extname(ruta).slice(1)};base64,${imagen.toString("base64")}`;
        } catch (error) {
            console.error(`Error al convertir la imagen ${ruta} a Base64:`, error);
            return "";
        }
    };

    const getMaterialesPorCodigoUnico = async (codigo_unico) => {
        const query = `
        SELECT
            m.id_material,
            m.nombre_de_material AS material,
            tm.tipo_de_material AS tipo,
            dd.cantidad_de_materiales_enviados_total AS cantidad,
            m.retorno AS retorno
            FROM logistica.tabla_item_contenedor ic
            LEFT JOIN logistica.tabla_despacho_detalle dd ON ic.id_item = dd.id_item
            LEFT JOIN logistica.tabla_material m ON dd.id_material = m.id_material
            LEFT JOIN logistica.tabla_tipo_material tm ON m.id_tipo_de_material = tm.id_tipo_de_material
            WHERE ic.codigo_unico = $1
            AND dd.id_despacho_detalle IS NOT NULL
        `;
        const result = await pool.query(query, [codigo_unico]);
        return result.rows;
    };

const dividirMaterialesUPA = (materiales, baseCaratula, tipo = 'ag') => {
    const materialesNormales = [];
    const caratulasExtras = [];

    for (const mat of materiales) {
        if (mat.id_material === 218 && mat.cantidad > 60) {
            // Normalizamos a 60
            materialesNormales.push({ ...mat, cantidad: 60 });

            // Sobrante
            const matSobrante = { ...mat, cantidad: mat.cantidad - 60 };
            caratulasExtras.push({
                ...baseCaratula,
                [`materiales_${tipo}`]: [matSobrante],
                es_sobrante: true
            });
        } else {
            materialesNormales.push(mat);
        }
    }
    return { materiales: materialesNormales, extras: caratulasExtras };
};

const getPDFCaratulasAuto = async (req, res) => {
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
        if (caratulas.length === 0) {
            return res.status(404).json({ message: "No se encontraron carátulas." });
        }
        const agrupadosPorAg = {};
        for (const caratula of caratulas) {
            const { ag_unico, ae_unico } = caratula;
            if (!agrupadosPorAg[ag_unico]) agrupadosPorAg[ag_unico] = [];
            agrupadosPorAg[ag_unico].push(ae_unico);
        }
        const resultadoFinal = [];
        const agUnicosVistos = new Set();
        for (const caratula of caratulas) {
            const { ag_unico, ae_unico } = caratula;
            const urlBase = 'https://wsilo.ine.gob.bo/api/caratulas';
            const qrAgCode = await QRCode.toDataURL(`${urlBase}?ag_unico=${ag_unico}`, { errorCorrectionLevel: 'L' });
            const qrAeCode = await QRCode.toDataURL(`${urlBase}?ae_unico=${ae_unico}`, { errorCorrectionLevel: 'L' });
            const id_caja = null;
            if (!agUnicosVistos.has(ag_unico)) {
                agUnicosVistos.add(ag_unico);
                const materialesOriginal = await getMaterialesPorCodigoUnico(ag_unico);
                const { materiales } = dividirMaterialesUPA(materialesOriginal, {
                    ag_unico,
                    id_caja,
                    qr_ag: qrAgCode,
                    nro_caja: "1/1",
                    codigo_departamental: caratula.codigo_departamental,
                    codigo_municipal: caratula.codigo_municipal,
                    area_agropecuaria: caratula.area_agropecuaria,
                    departamento: caratula.departamento,
                    municipio: caratula.municipio
                }, 'ag');
                resultadoFinal.push({
                    ag_unico,
                    id_caja,
                    qr_ag: qrAgCode,
                    nro_caja: "1/1",
                    materiales_ag: materiales,
                    codigo_departamental: caratula.codigo_departamental,
                    codigo_municipal: caratula.codigo_municipal,
                    area_agropecuaria: caratula.area_agropecuaria,
                    departamento: caratula.departamento,
                    municipio: caratula.municipio
                });
                const sufijos = ['_CO', '_EX', '_JAG'];
                for (const sufijo of sufijos) {
                    const codigoUnicoNuevo = ag_unico + sufijo;
                    const qrNuevo = await QRCode.toDataURL(`${urlBase}?ag_unico=${codigoUnicoNuevo}`, { errorCorrectionLevel: 'L' });
                    const materialesNuevo = await getMaterialesPorCodigoUnico(codigoUnicoNuevo);
                    const { materiales: matsNuevo } = dividirMaterialesUPA(materialesNuevo, {
                        ag_unico: codigoUnicoNuevo,
                        id_caja,
                        qr_ag: qrNuevo,
                        nro_caja: "1/1",
                        codigo_departamental: caratula.codigo_departamental,
                        codigo_municipal: caratula.codigo_municipal,
                        area_agropecuaria: caratula.area_agropecuaria,
                        departamento: caratula.departamento,
                        municipio: caratula.municipio
                    }, 'ag');
                    resultadoFinal.push({
                        ag_unico: codigoUnicoNuevo,
                        id_caja,
                        qr_ag: qrNuevo,
                        nro_caja: "1/1",
                        materiales_ag: matsNuevo,
                        codigo_departamental: caratula.codigo_departamental,
                        codigo_municipal: caratula.codigo_municipal,
                        area_agropecuaria: caratula.area_agropecuaria,
                        departamento: caratula.departamento,
                        municipio: caratula.municipio
                    });
                }
            }
            const listaAe = agrupadosPorAg[ag_unico] || [];
            const indexAe = listaAe.indexOf(ae_unico) + 1;
            const totalAe = listaAe.length;
            const materialesAe = await getMaterialesPorCodigoUnico(ae_unico);
            const { materiales: matsAe, extras: extrasAe } = dividirMaterialesUPA(materialesAe, {
                ...caratula,
                ag_unico,
                ae_unico,
                id_caja, 
                qr_ae: qrAeCode,
                nro_bolsa: `${indexAe}/${totalAe}`
            }, 'ae');
            if (!caratula.es_sobrante) {
                resultadoFinal.push({
                    ...caratula,
                    ag_unico,
                    ae_unico,
                    id_caja, 
                    qr_ae: qrAeCode,
                    nro_bolsa: `${indexAe}/${totalAe}`,
                    materiales_ae: matsAe
                });
            }
            extrasAe.forEach(extra => resultadoFinal.push(extra));
        }
                const htmlPath = path.join(__dirname, '../../../PDF/caratulas_generadas.html');
                const htmlTemplate = fs.readFileSync(htmlPath, 'utf-8');
                const logo1Base64 = convertirImagenesABase64(path.resolve(__dirname, "../../../PDF/img/LOGO_CENSO_1.png"));
                const logo2Base64 = convertirImagenesABase64(path.resolve(__dirname, "../../../PDF/img/LOGO_CENSO_2.jpeg"));
            let cajasPorAG = {};
            resultadoFinal.forEach(caja => {
                const agBase = (caja.ag_unico || '').replace(/(_CO|_EX|_JAG)$/i, '');
                if (!cajasPorAG[agBase]) {
                    cajasPorAG[agBase] = {
                        cajasAG: [],
                        cajasAE: []
                    };
                }
                if (caja.ag_unico && !cajasPorAG[agBase].cajasAG.some(c => c.ag_unico === caja.ag_unico)) {
                    cajasPorAG[agBase].cajasAG.push(caja);
                }
                if (caja.ae_unico) {
                    if (!cajasPorAG[agBase].cajasAE.some(c => c.ae_unico === caja.ae_unico && c.es_sobrante === caja.es_sobrante)) {
                        cajasPorAG[agBase].cajasAE.push(caja);
                    }
                }
            });
            let AG_AE_HTML = Object.values(cajasPorAG).map(({ cajasAG, cajasAE }) => {
            const hojasAG = cajasAG.map(cajaAG => {
                const ag_unico = cajaAG.ag_unico;
                let textoTitulo = 'JEFE DE ÁREA AGROPECUARIA';
                if (cajaAG.es_carátula_sobrante) textoTitulo = 'CENTRO OPERATIVO';
                else if (ag_unico.endsWith('_EX')) textoTitulo = 'CAJA CON MATERIAL EXTRA';
                else if (ag_unico.endsWith('_JAG')) textoTitulo = 'JEFE AGROPECUARIO';
                const materialesAGArray = cajaAG.materiales_ag || [];
                const materialesAG = materialesAGArray.length > 0
                    ? materialesAGArray.map(material => `
                        <tr>
                            <td style="padding:2px 4px;font-size:6px;font-weight:bold;font-family:Arial,sans-serif;">
                                ${material.material.toUpperCase()}
                            </td>
                            <td style="border:1px solid green;text-align:center;padding:1px 2px;font-size:8px;">
                                ${material.cantidad}
                            </td>
                            <td style="border:1px solid green;text-align:center;padding:1px 2px;font-size:8px;"></td>
                            <td style="border:1px solid green;text-align:center;padding:1px 2px;font-size:8px;">
                                ${material.retorno}
                            </td>
                        </tr>
                    `).join('')
                    : `<tr>
                        <td colspan="4" style="padding:4px;text-align:center;color:red;font-size:8px;font-weight:bold;font-family:Arial,sans-serif;">
                            * ESTA CARÁTULA NO TIENE MATERIALES REGISTRADOS *
                        </td>
                    </tr>`;
                return `
                    <table cellspacing="0" border="0" width="100%">
                        <tr>
                            <td align="center" width="25%">
                                <img src="${logo1Base64}" width="150" height="60">
                            </td>
                            <td align="center" width="50%">
                                <div style="font-family:Arial;font-size:8px;font-weight:bold;text-align:center;line-height:1.5;">
                                    CENSO AGROPECUARIO 2025<br>
                                    PRUEBA EXPERIMENTAL<br>
                                    ${textoTitulo}
                                </div>
                            </td>
                            <td align="center" width="25%">
                                <img src="${logo2Base64}" width="70" height="30">
                            </td>
                        </tr>
                        <td colspan="3" bgcolor="#00B050" style="color:white;font-family:Arial;font-size:13px;font-weight:bold;padding:6px;">
                            <table width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;">
                                <tr>
                                    <td>CÓDIGO ÁREA AGROPECUARIA</td>
                                    <td style="margin-right:15px;">${cajaAG.ag_unico}</td>
                                </tr>
                            </table>
                        </td>
                    </table>
                    <table cellspacing="0" width="100%" style="border:2px solid #b04353;margin:20px 0;font-size:6px;">
                        <tr>
                            <td width="30%" style="border-right:2px solid #fff;text-align:center;padding:6px;font-family:Arial,sans-serif;font-size:6px;font-weight:bold;">
                                <div style="border:1px solid #b04353;border-radius:4px;padding:4px 6px;">
                                    <h4 style="margin:0 0 2px 0;font-size:7px;font-weight:bold;color:#b04353;">
                                        Caja: ${cajaAG.nro_caja}
                                    </h4>
                                    <img src="${cajaAG.qr_ag}" alt="QR" style="width:75px;height:75px;">
                                </div>
                                <div style="margin-top:6px;text-align:center;">
                                    <div style="margin-bottom:4px;font-size:8px;color:#333;">CÓDIGO DEPARTAMENTAL</div>
                                    <div style="border:1px solid #b04353;padding:2px 6px;font-size:8px;color:#333;border-radius:3px;">
                                        ${cajaAG.codigo_departamental}
                                    </div>
                                    <div style="margin:4px 0;font-size:8px;color:#333;">CÓDIGO UTCA</div>
                                    <div style="border:1px solid #b04353;padding:2px 6px;font-size:8px;color:#333;border-radius:3px;">
                                        ${cajaAG.codigo_municipal}
                                    </div>
                                    <div style="margin:4px 0;font-size:8px;color:#333;">ÁREA AGROPECUARIA</div>
                                    <div style="border:1px solid #b04353;padding:2px 6px;font-size:8px;color:#333;border-radius:3px;">
                                        ${cajaAG.area_agropecuaria}
                                    </div>
                                </div>
                            </td>
                            <td width="70%" style="padding:10px;font-family:Arial,sans-serif;">
                                <div style="font-size:9px;font-weight:bold;text-align:center;color:rgb(62,108,64);">MATERIALES CENSALES - AG</div>
                                <table width="100%" style="border-collapse:separate;border-spacing:5px;margin-top:10px;">
                                    <tr style="font-weight:bold;background-color:#f5f5dc;text-align:center;">
                                        <td style="padding:4px;border:1px solid #ddd;font-size:7px;">Material</td>
                                        <td style="padding:4px;border:1px solid #ddd;font-size:6px;">Enviados</td>
                                        <td style="padding:4px;border:1px solid #ddd;font-size:6px;">Utilizadas</td>
                                        <td style="padding:4px;border:1px solid #ddd;font-size:6px;">Retorna</td>
                                    </tr>
                                    ${materialesAG}
                                </table>
                            </td>
                        </tr>
                    </table>
                `;
            });
    const hojasAE = cajasAE.flatMap(cajaAE => {
        const materialesAEArray = cajaAE.materiales_ae || [];
        const materialesAE = materialesAEArray.length > 0
            ? materialesAEArray.map(material => `
                <tr>
                    <td style="padding:2px 4px;font-size:6px;font-weight:bold;font-family:Arial,sans-serif;">
                        ${material.material.toUpperCase()}
                    </td>
                    <td style="border:1px solid green;text-align:center;padding:1px 2px;font-size:8px;">
                        ${material.cantidad}
                    </td>
                    <td style="border:1px solid green;text-align:center;padding:1px 2px;font-size:8px;"></td>
                    <td style="border:1px solid green;text-align:center;padding:1px 2px;font-size:8px;">
                        ${material.retorno}
                    </td>
                </tr>
            `).join('')
            : `<tr><td colspan="4" style="padding:4px;text-align:center;color:red;font-size:8px;font-weight:bold;font-family:Arial,sans-serif;">* ESTA CARÁTULA NO TIENE MATERIALES REGISTRADOS *</td></tr>`;
        const caratulaAE = `
            <table cellspacing="0" border="0" width="100%">
                <tr>
                    <td align="center" width="25%">
                        <img src="${logo1Base64}" width="150" height="60">
                    </td>
                    <td align="center" width="50%">
                        <div style="font-family:Arial;font-size:8px;font-weight:bold;text-align:center;line-height:1.5;">
                            CENSO AGROPECUARIO 2025<br>
                            PRUEBA EXPERIMENTAL<br>
                            ÁREA ENUMERADA - EMPADRONADOR
                        </div>
                    </td>
                    <td align="center" width="25%">
                        <img src="${logo2Base64}" width="70" height="30">
                    </td>
                </tr>
                <td colspan="3" bgcolor="#00B050" style="color:white;font-family:Arial;font-size:13px;font-weight:bold;padding:6px;">
                    <table width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;">
                        <tr>
                            <td>CÓDIGO ÁREA ENUMERADA</td>
                            <td style="margin-right:15px;">${cajaAE.ae_unico}</td>
                        </tr>
                    </table>
                </td>
            </table>
            <table cellspacing="0" width="100%" style="border:2px solid #b04353;margin:20px 0;border-collapse:collapse;font-size:6px;">
                <tr>
                    <td width="30%" style="border-right:2px solid #fff;text-align:center;padding:6px;font-family:Arial,sans-serif;font-size:6px;font-weight:bold;">
                        <div style="border:1px solid #b04353;border-radius:4px;padding:4px 6px;">
                            <h4 style="margin:0 0 2px 0;font-size:7px;font-weight:bold;color:#b04353;">
                                Bolsa: ${cajaAE.nro_bolsa}
                            </h4>
                            <img src="${cajaAE.qr_ae}" alt="QR" style="width:75px;height:75px;">
                        </div>
                        <div style="margin-top:6px;text-align:center;">
                            <div style="margin-bottom:4px;font-size:8px;color:#333;">CÓDIGO DEPARTAMENTAL</div>
                            <div style="border:1px solid #b04353;padding:2px 6px;font-size:8px;color:#333;border-radius:3px;">
                                ${cajaAE.codigo_departamental}
                            </div>
                            <div style="margin:4px 0;font-size:8px;color:#333;">CÓDIGO UTCA</div>
                            <div style="border:1px solid #b04353;padding:2px 6px;font-size:8px;color:#333;border-radius:3px;">
                                ${cajaAE.codigo_municipal}
                            </div>
                            <div style="margin:4px 0;font-size:8px;color:#333;">ÁREA AGROPECUARIA</div>
                            <div style="border:1px solid #b04353;padding:2px 6px;font-size:8px;color:#333;border-radius:3px;">
                                ${cajaAE.area_agropecuaria}
                            </div>
                            <div style="margin:4px 0;font-size:8px;color:#333;">ÁREA ENUMERADA</div>
                            <div style="border:1px solid #b04353;padding:2px 6px;font-size:8px;color:#333;border-radius:3px;">
                                ${cajaAE.area_enumerada}
                            </div>
                        </div>
                    </td>
                    <td width="70%" style="padding:10px;font-family:Arial,sans-serif;">
                        <div style="font-size:9px;font-weight:bold;text-align:center;color:rgb(62,108,64);">MATERIALES CENSALES - AE</div>
                        <table width="100%" style="border-collapse:separate;border-spacing:5px;margin-top:10px;">
                            <tr style="font-weight:bold;background-color:#f5f5dc;text-align:center;">
                                <td style="padding:4px;border:1px solid #ddd;font-size:7px;">Material</td>
                                <td style="padding:4px;border:1px solid #ddd;">Enviados</td>
                                <td style="padding:4px;border:1px solid #ddd;">Utilizadas</td>
                                <td style="padding:4px;border:1px solid #ddd;">Retorna</td>
                            </tr>
                            ${materialesAE}
                        </table>
                    </td>
                </tr>
            </table>
        `;
        return [caratulaAE];
    });
        const todasCaratulas = [...hojasAG, ...hojasAE];
        let htmlPorPagina = '';
        for (let i = 0; i < todasCaratulas.length; i += 2) {
            const caratula1 = todasCaratulas[i] || '';
            const caratula2 = todasCaratulas[i + 1] || '';
            htmlPorPagina += `
                <div style="width:100%; display:flex; justify-content:space-between; ${i + 2 < todasCaratulas.length ? 'page-break-after:always;' : ''}">
                    ${caratula1}
                    ${caratula2}
                </div>
            `;
        }
        return htmlPorPagina;
        }).join('');
        const renderedHtml = htmlTemplate
        .replace(/<%= caratula_area_ag_ae %>/g, AG_AE_HTML)
        .replace(/{{ logo1Base64 }}/g, logo1Base64)
        .replace(/{{ logo2Base64 }}/g, logo2Base64);
            const options = { format: 'A4', orientation: 'portrait', border:  '10mm' };
            pdf.create(renderedHtml, options).toFile(`./pdfs/Caratulas_Prueba_Piloto.pdf`, (err, result) => {
                if (err) {
                    console.error('Error al generar el PDF:', err);
                    return res.status(500).json({ message: 'Error al generar el PDF' });
                }
                res.download(result.filename, `Caratulas_Prueba_Piloto.pdf`);
            });
        } catch (error) {
            console.error('Error al obtener datos del despacho:', error);
            res.status(500).json({ message: 'Error del servidor' });
        }
    };

const getPDFAsignacion = async (req, res) => {
    try {
        const { id_usuario } = req.params;
        const { estado_asignacion } = req.query; 
        
        if (!id_usuario) {
            return res.status(400).json({ message: 'Debe proporcionar un id_usuario.' });
        }
        const query = `
            SELECT 
                u.id_usuario,
                u.nombres || ' ' || u.ap_paterno || ' ' || u.ap_materno AS usuario,
                u.ci,
                u.jefe_agropecuario,
                u.departamento,
                u.cargo_silo,
                u.municipio,
                c.nombre_cargo AS cargo,
                ar.nombre_area AS area,
                -- Datos del responsable
                ru.nombres || ' ' || ru.ap_paterno || ' ' || ru.ap_materno AS responsable_nombre,
                ru.ci AS responsable_ci,
                rc.nombre_cargo AS responsable_cargo,
                ru.cargo_silo AS responsable_cargo_silo,
                json_agg(json_build_object(
                    'material', mat.nombre_de_material,
                    'codigo_de_material', mat.codigo_de_material, 
                    'detalle_de_material', mat.detalle_de_material, 
                    'tipo', tm.tipo_de_material,
                    'cantidad_asignada', a.cantidad_asignada,
                    'estado_asignacion', a.estado_asignacion,
                    'documento_subido', a.respaldo,
                    'archivo_url', CASE 
                                    WHEN a.respaldo IS NOT NULL THEN 'uploads/' || a.respaldo
                                    ELSE NULL 
                                END,
                    'fecha_asignacion', a.fecha_de_creacion
                )) AS materiales_asignados
            FROM logistica.tabla_asignacion a
            INNER JOIN logistica.tabla_usuarios u ON a.id_usuario = u.id_usuario
            INNER JOIN logistica.tabla_cargo c ON u.id_cargo = c.id_cargo
            INNER JOIN logistica.tabla_area ar ON u.id_area = ar.id_area 
            INNER JOIN logistica.tabla_material mat ON a.id_material = mat.id_material
            INNER JOIN logistica.tabla_tipo_material tm ON a.id_tipo_de_material = tm.id_tipo_de_material
            LEFT JOIN logistica.tabla_usuarios ru ON a.id_responsable_asignacion = ru.id_usuario
            LEFT JOIN logistica.tabla_cargo rc ON ru.id_cargo = rc.id_cargo
            WHERE a.id_usuario = $1
                AND tm.tipo_de_material IN ('OPERATIVO DE CAMPO', 'CAPACITACION', 'TABLETAS', 'DIFUSION Y COMUNICACION', 'GPS CARTOGRAFIA')
                ${estado_asignacion 
                ? "AND a.estado_asignacion = $2" 
                : "AND a.estado_asignacion != 'DEVUELTO'"}
            GROUP BY u.id_usuario, u.ci, c.nombre_cargo, ar.nombre_area, u.jefe_agropecuario, u.departamento, u.municipio,
                    ru.nombres, ru.ap_paterno, ru.ap_materno, ru.ci, rc.nombre_cargo, ru.cargo_silo
            ORDER BY usuario;
        `;
        const params = estado_asignacion ? [id_usuario, estado_asignacion] : [id_usuario];
        const result = await pool.query(query, params);
        if (result.rows.length === 0) {
            return res.status(404).json({ message: 'No se encontraron asignaciones para este usuario.' });
        }
            const data = result.rows[0];
            let fechaFormateada = 'Fecha no disponible';
                if (Array.isArray(data.materiales_asignados) && data.materiales_asignados.length > 0) {
                    const fechaRaw = data.materiales_asignados[0].fecha_asignacion;
                    
                    if (fechaRaw) {
                        const fechaObj = new Date(fechaRaw);
                        
                        if (!isNaN(fechaObj)) {
                            const dia = fechaObj.getDate().toString().padStart(2, '0');
                            const meses = [
                                'enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio',
                                'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'
                            ];
                            const mesNombre = meses[fechaObj.getMonth()];
                            const anio = fechaObj.getFullYear();
                            
                            fechaFormateada = `${dia} de ${mesNombre} de ${anio}`;
                        }
                    }
                }
            data.fecha_formateada = fechaFormateada;
            const htmlPath = path.join(__dirname, '../../../PDF/asignacion-pdf.html');
            const htmlTemplate = fs.readFileSync(htmlPath, 'utf-8');
            const logo1Base64 = convertirImagenesABase64(path.resolve(__dirname, "../../../PDF/img/LOGO_CENSO_1.png"));
            const logo2Base64 = convertirImagenesABase64(path.resolve(__dirname, "../../../PDF/img/LOGO_CENSO_2.jpeg"));
            const renderedHtml = htmlTemplate
                .replace(/<%= usuario %>/g, data.usuario)  
                .replace(/<%= ci %>/g, data.ci)
                .replace(/<%= departamento %>/g, data.departamento)
                .replace(/<%= cargo %>/g, data.cargo || 'No disponible')
                .replace(/<%= area %>/g, data.area || 'No disponible')
                .replace(/<%= cargo_silo %>/g, data.cargo_silo || 'No Asignado')
                .replace(/<%= responsable_area %>/g, data.responsable_area || 'No disponible')
                .replace(/<%= responsable_nombre %>/g, data.responsable_nombre || 'No disponible')
                .replace(/<%= responsable_ci %>/g, data.responsable_ci || 'No disponible')
                .replace(/<%= responsable_cargo %>/g, data.responsable_cargo || 'No disponible')
                .replace(/<%= responsable_cargo_silo %>/g, data.responsable_cargo_silo || 'No Asignado')
                .replace(/<%= fecha %>/g, data.fecha_formateada)
                .replace(/{{ logo1Base64 }}/g, logo1Base64)
                .replace(/{{ logo2Base64 }}/g, logo2Base64)
                .replace(/<%= materiales %>/g, `
                    <table style="width: 100%; border-collapse: collapse;">
                        <thead>
                            <tr>
                                <th style="border: 1px solid #000000; padding: 3px; text-align: center; background-color: #fef3b3;">
                                    <b><font face="Arial" style="font-size: 6px;">Nro.</font></b>
                                </th>
                                <th style="border: 1px solid #000000; padding: 3px; text-align: center; background-color: #fef3b3;">
                                    <b><font face="Arial" style="font-size: 6px;">TIPO DE MATERIAL</font></b>
                                </th>
                                <th style="border: 1px solid #000000; padding: 3px; text-align: center; background-color: #fef3b3;">
                                    <b><font face="Arial" style="font-size: 6px;">NOMBRE DE MATERIAL</font></b>
                                </th>
                                <th style="border: 1px solid #000000; padding: 3px; text-align: center; background-color: #fef3b3;">
                                    <b><font face="Arial" style="font-size: 6px;">CÓDIGO DE MATERIAL</font></b>
                                </th>
                                <th style="border: 1px solid #000000; padding: 3px; text-align: center; background-color: #fef3b3;">
                                    <b><font face="Arial" style="font-size: 6px;">DETALLE DE MATERIAL</font></b>
                                </th>
                                <th style="border: 1px solid #000000; padding: 3px; text-align: center; background-color: #fef3b3;">
                                    <b><font face="Arial" style="font-size: 6px;">CANTIDAD ASIGNADA</font></b>
                                </th>
                                <th style="border: 1px solid #000000; padding: 3px; text-align: center; background-color: #fef3b3;">
                                    <b><font face="Arial" style="font-size: 6px;">ESTADO</font></b>
                                </th>
                            </tr>
                        </thead>
                        <tbody>
                            ${data.materiales_asignados.map((materiales_asignado, index) => {
                                return `
                                <tr>
                                    <td style="border: 1px solid #000000; padding: 1px; text-align: center;">
                                        <b><font face="Arial" style="font-size: 6px;" color="#000000">${index + 1}</font></b>
                                    </td>
                                    <td style="border: 1px solid #000000; padding: 1px; text-align: center;">
                                        <b><font face="Arial" style="font-size: 6px;" color="#000000">${materiales_asignado.tipo}</font></b>
                                    </td>
                                    <td style="border: 1px solid #000000; padding: 1px; text-align: center;">
                                        <b><font face="Arial" style="font-size: 6px;">${materiales_asignado.material}</font></b>
                                    </td>
                                    <td style="border: 1px solid #000000; padding: 1px; text-align: center;">
                                        <b><font face="Arial" style="font-size: 6px;">${materiales_asignado.codigo_de_material}</font></b>
                                    </td>
                                    <td style="border: 1px solid #000000; padding: 1px; text-align: center; max-width: 160px; overflow: hidden; ">
                                        <b><font face="Arial" style="font-size: 6px;">${materiales_asignado.detalle_de_material}</font></b>
                                    </td>
                                    <td style="border: 1px solid #000000; padding: 1px; text-align: center;">
                                        <b><font face="Arial" style="font-size: 6px;">${materiales_asignado.cantidad_asignada}</font></b>
                                    </td>
                                    <td style="border: 1px solid #000000; padding: 1px; text-align: center;">
                                        <div style="display: flex; justify-content: center; align-items: center; font-weight: bold; font-size: 6px;">
                                            <label style="margin-right: 10px; display: flex; align-items: center; justify-content: center;">
                                                <input type="radio" name="estado_material_${index}" value="BUENO" /> NUEVO
                                            </label>
                                            <label style="margin-right: 10px; display: flex; align-items: center; justify-content: center;">
                                                <input type="radio" name="estado_material_${index}" value="REGULAR" /> REGULAR
                                            </label>
                                            <label style="display: flex; align-items: center; justify-content: center;">
                                                <input type="radio" name="estado_material_${index}" value="MALO" /> MALO
                                            </label>
                                        </div>
                                    </td>
                                </tr>
                            `;
                            }).join('')}
                        </tbody>
                    </table>
                `);
            const options = {
                format: 'A4',
                orientation: 'portrait',
                border: {
                    top: '10mm',          
                    right: '10mm',        
                    bottom: '10mm',       
                    left: '10mm'          
                },
                footer: {
                    height: '20mm',
                    contents: `
                        <div style="width: 100%; text-align: center; font-size: 6px;">
                            <div style="text-align: left; font-weight: bold; margin-bottom: 5px; font-size: 6px;">
                                La Paz, ........... de .......................... de ...............
                            </div>
                            <br>
                            <div style="width: 100%; font-weight: bold; text-align: center; padding-top: 3px; border-top: 1px solid black; font-size: 6px;">
                                <div style="margin-bottom: 3px; font-size: 6px;">CENSO AGROPECUARIO - PRUEBA EXPERIMENTAL</div>
                                <div style="margin-bottom: 3px; font-size: 6px;">Instituto Nacional de Estadística (INE)</div>
                            </div>
                        </div>`
                },
                base: 'file://' + path.join(__dirname, '../../../PDF/')
            };
            pdf.create(renderedHtml, options).toFile('./pdfs/asignacion.pdf', (err, result) => {
                if (err) {
                    console.error('Error al generar el PDF:', err);
                    return res.status(500).json({ message: 'Error al generar el PDF' });
                }
                console.log('PDF generado exitosamente:', result.filename);
                        const nombreLimpio = data.usuario.replace(/\s+/g, '_').replace(/[^\w\-]/g, ''); //
                const nombreArchivo = `Asignacion_${nombreLimpio}.pdf`;
                
                            res.download(result.filename, nombreArchivo, (err) => {
                    if (err) {
                        console.error('Error al enviar el archivo:', err);
                        res.status(500).json({ message: 'Error al enviar el PDF' });
                    }
                });
            });
            
        } catch (error) {
            console.error('Error al obtener datos de la asignacion de materiales:', error);
            res.status(500).json({ message: 'Error del servidor' });
        }
    };

const getPDFActa = async (req, res) => {
    try {
        const { departamento } = req.query;
        let query = `
            SELECT DISTINCT ON (tic.codigo_unico, d.nombre_departamento)
                tic.codigo_unico AS codigo_caja,
                d.nombre_departamento AS departamento_destino,
                tic.fecha_creacion
            FROM logistica.tabla_item_contenedor tic
            JOIN logistica.tabla_usuarios u ON tic.id_usuario = u.id_usuario
            JOIN logistica.tabla_departamento d ON tic.id_departamento = d.id_departamento
            WHERE tic.codigo_unico ~ '^[0-9]{5}$'
        `;
        const queryParams = [];
        if (departamento) {
            queryParams.push(departamento);
            query += ` AND d.id_departamento = $1`;
        }
        query += `
            ORDER BY tic.codigo_unico, d.nombre_departamento, tic.fecha_creacion DESC
        `;
        const { rows: codigos } = await pool.query(query, queryParams);
        if (codigos.length === 0) {
            return res.status(404).json({ message: `No se encontraron registros` });
        }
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
        const htmlPath = path.join(__dirname, '../../../PDF/acta_entrega.html');
        const htmlTemplate = fs.readFileSync(htmlPath, 'utf-8');
        const logo1Base64 = convertirImagenesABase64(path.resolve(__dirname, "../../../PDF/img/LOGO_CENSO_1.png"));
        const logo2Base64 = convertirImagenesABase64(path.resolve(__dirname, "../../../PDF/img/LOGO_CENSO_2.jpeg"));
        const renderedHtml = htmlTemplate
            .replace(/{{ logo1Base64 }}/g, logo1Base64)
            .replace(/{{ logo2Base64 }}/g, logo2Base64)
            .replace(/{{ fecha }}/g, fecha)
            .replace(/{{ hora }}/g, hora)
            .replace(/{{ encargado_produccion }}/g, encargadoProduccion)
            .replace(/{{ encargado_almacen }}/g, encargadoAlmacen)
            .replace(/{{ encargado_distribucion }}/g, encargadoDistribucion)
            .replace(/<%= materiales %>/g, codigos.map((caja, index) => {
                return `
                <tr>
                    <td colspan="2" style="border:1px solid #000; text-align:center; font-size: 7px;">${index + 1}</td>
                    <td colspan="4" style="border:1px solid #000; text-align:center; font-size: 7px;">${caja.codigo_caja}</td>
                    <td colspan="4" style="border:1px solid #000; text-align:center; font-size: 7px;">□</td>
                    <td colspan="4" style="border:1px solid #000; text-align:center; font-size: 7px;">□</td>
                    <td colspan="6" style="border:1px solid #000; text-align:center; font-size: 7px;"></td>
                </tr>
                `;
            }).join(""));
        const options = {
            format: 'A4',
            orientation: 'portrait',
            border: { top: '10mm', right: '10mm', bottom: '10mm', left: '10mm' },
            base: 'file://' + path.join(__dirname, '../../../PDF/')
        };
        pdf.create(renderedHtml, options).toFile('./pdfs/acta_entrega.pdf', (err, result) => {
            if (err) {
                console.error('❌ Error al generar el PDF:', err);
                return res.status(500).json({ message: 'Error al generar el PDF' });
            }
            const nombreArchivo = `Acta de Entrega.pdf`; 
            res.download(result.filename, nombreArchivo, (err) => {
                if (err) {
                    console.error('❌ Error al enviar el archivo:', err);
                    res.status(500).json({ message: 'Error al enviar el PDF' });
                }
            });
        });
    } catch (error) {
        console.error('❌ Error al obtener datos de acta de materiales:', error);
        res.status(500).json({ message: 'Error del servidor' });
    }
};

const getListadodeMateriales = async (req, res) => {
    try {
        const { departamento } = req.query;
        let query = `
        SELECT
            ic.id_item,
            ic.nombre_item,
            ic.codigo_unico,
            ic.estado,
            c.nombre_contenedor,
            dpto.nombre_departamento,
            muni.nombre_municipio,
            json_agg(
                DISTINCT jsonb_build_object(
                    'id_material', m.id_material,
                    'material', m.nombre_de_material,
                    'tipo', tm.tipo_de_material,
                    'cantidad', dd.cantidad_de_materiales_enviados_total,
                    'estado', dd.estado_de_los_materiales,
                    'retorno', m.retorno
                )
            ) FILTER (WHERE dd.id_despacho_detalle IS NOT NULL) AS materiales
        FROM logistica.tabla_item_contenedor ic
        JOIN logistica.tabla_contenedor c ON ic.id_contenedor = c.id_contenedor
        JOIN logistica.tabla_departamento dpto ON ic.id_departamento = dpto.id_departamento
        LEFT JOIN logistica.tabla_municipio muni ON ic.id_municipio = muni.id_municipio
        LEFT JOIN logistica.tabla_despacho_detalle dd ON ic.id_item = dd.id_item
        LEFT JOIN logistica.tabla_material m ON dd.id_material = m.id_material
        LEFT JOIN logistica.tabla_tipo_material tm ON m.id_tipo_de_material = tm.id_tipo_de_material
        `;
        if (departamento) {
            query += ` WHERE dpto.id_departamento = ${departamento} `;
        }
        query += `
        GROUP BY ic.id_item, ic.nombre_item, ic.codigo_unico, ic.estado, 
            c.nombre_contenedor, dpto.nombre_departamento, muni.nombre_municipio
        ORDER BY ic.id_item ASC
        `;
        const { rows } = await pool.query(query);
        const cajas = [], bolsas = [], cajasExtra = [], cajasCO = [], cajasJAG = [];
        for (const item of rows) {
        switch (item.nombre_contenedor) {
            case 'CAJA': cajas.push({ ...item, bolsas: [] }); break;
            case 'BOLSA': bolsas.push(item); break;
            case 'CAJA_EXTRA': cajasExtra.push(item); break;
            case 'CENTRO_OPERATIVO': cajasCO.push(item); break;
            case 'CAJA_JEFE_AG': cajasJAG.push(item); break;
        }
        }
        for (const caja of cajas) {
        const base = caja.codigo_unico;
        caja.bolsas = bolsas.filter(b => 
            b.codigo_unico !== base && 
            b.codigo_unico.startsWith(base) && 
            !b.codigo_unico.includes('_EX') &&
            !b.codigo_unico.includes('_CO') &&
            !b.codigo_unico.includes('_JAG')
        );
        caja.caja_extra = cajasExtra.find(c => c.codigo_unico === `${base}_EX`) || null;
        caja.caja_co = cajasCO.find(c => c.codigo_unico === `${base}_CO`) || null;
        caja.caja_jag = cajasJAG.find(c => c.codigo_unico === `${base}_JAG`) || null;
        }
        const htmlPath = path.join(__dirname, "../../../PDF/listadoMateriales.html");
        const htmlTemplate = fs.readFileSync(htmlPath, "utf-8");
        const logo1Base64 = convertirImagenesABase64(path.resolve(__dirname, "../../../PDF/img/LOGO_CENSO_1.png"));
        const logo2Base64 = convertirImagenesABase64(path.resolve(__dirname, "../../../PDF/img/LOGO_CENSO_2.jpeg"));
        const fecha = new Date().toLocaleDateString("es-BO", { timeZone: "America/La_Paz" });
        const hora = new Date().toLocaleTimeString("es-BO", { timeZone: "America/La_Paz" });
        const renderedHtml = htmlTemplate
        .replace(/{{ logo1Base64 }}/g, logo1Base64)
        .replace(/{{ logo2Base64 }}/g, logo2Base64)
        .replace(/{{ fecha }}/g, fecha)
        .replace(/{{ hora }}/g, hora)
        .replace(/<%= items %>/g, cajas.map((caja, i) => `
            <table width="100%" border="0" cellspacing="0" cellpadding="2" style="border-collapse: collapse; margin-bottom:5px;">
                <tr>
                    <td colspan="2" rowspan="3"><img src="${logo1Base64}" width="70"></td>
                    <td colspan="6" style="text-align:center;"><b>INSTITUTO NACIONAL DE ESTADÍSTICA - PROYECTO CENSO</b></td>
                    <td colspan="2" rowspan="3"><img src="${logo2Base64}" width="70"></td>
                </tr>
                <tr>
                    <td colspan="6" bgcolor="#E2F0D9" style="text-align:center;"><b>LISTADO DE MATERIALES</b></td>
                </tr>
                <tr>
                    <td colspan="6" style="text-align:center;"><b>FECHA: ${fecha} - HORA: ${hora}</b></td>
                </tr>
            </table>
            <br>
            <table width="100%" border="1" cellspacing="0" cellpadding="0" style="border-collapse: collapse; table-layout: fixed; margin:0;">
            <tr>
                <td width="33%" valign="top" style="padding:4px;">
                    <b style="background-color:#E2F0D9;display:block;padding:4px;">CAJA ${i + 1}: ${caja.codigo_unico} (${caja.nombre_departamento})</b>
                    <table width="100%" border="0" cellspacing="0" cellpadding="2" style="border-collapse: collapse;">
                        ${(caja.materiales || []).map((m, index) => `
                        <tr>
                            <td style="font-weight:bold; width:10%; text-align:center; padding:2px;">${index + 1}</td>
                            <td style="font-weight:bold; width:80%; text-align:left; padding:2px;">${m.material}: ${m.cantidad}</td>
                            <td style="font-weight:bold; width:20%; text-align:center; padding:2px; color:#666;">${m.retorno || '---'}</td>
                        </tr>
                        `).join('')}
                    </table>
                </td>
                <td width="33%" valign="top" style="padding:4px;">
                    ${(caja.bolsas || []).map((bolsa, j) => `
                    <div style="background-color:#FCE4D6;padding:4px;margin-top:4px;"><b>BOLSA ${j + 1}: ${bolsa.codigo_unico}</b></div>
                    <table width="100%" border="0" cellspacing="0" cellpadding="2" style="border-collapse: collapse;">
                        ${(bolsa.materiales || []).map((mb, index) => `
                        <tr>
                            <td style="font-weight:bold; width:10%; text-align:center; padding:2px;">${index + 1}</td>
                            <td style="font-weight:bold; width:80%; text-align:left; padding:2px;">${mb.material}: ${mb.cantidad}</td>
                            <td style="font-weight:bold; width:10%; text-align:center; padding:2px; color:#666;">${mb.retorno || '---'}</td>
                        </tr>
                        `).join('')}
                    </table>
                    `).join('')}
                </td>
                <td width="33%" valign="top" style="padding:4px;">
                    ${['caja_extra','caja_co','caja_jag'].map(tipo => caja[tipo] ? `
                    <div style="background-color:${tipo === 'caja_extra' ? '#DDEBF7' : tipo === 'caja_co' ? '#FFF2CC' : '#ffd9d9'}; padding:4px; margin-top:4px;">
                        <b>${tipo === 'caja_extra' ? 'CAJA EXTRA' : tipo === 'caja_co' ? 'CENTRO OPERATIVO' : 'CAJA JAG'}: ${caja[tipo].codigo_unico}</b>
                    </div>
                    <table width="100%" border="0" cellspacing="0" cellpadding="2" style="border-collapse: collapse;">
                        ${(caja[tipo].materiales || []).map((m, index) => `
                        <tr>
                            <td style="font-weight:bold; width:10%; text-align:center; padding:2px;">${index + 1}</td>
                            <td style="font-weight:bold; width:80%; text-align:left; padding:2px;">${m.material}: ${m.cantidad}</td>
                            <td style="font-weight:bold; width:10%; text-align:center; padding:2px; color:#666;">${m.retorno || '---'}</td>
                        </tr>
                        `).join('')}
                    </table>
                    ` : '').join('')}
                </td>
            </tr>
            </table>
            <div style="page-break-after: always;"></div>
        `).join(""));
        const options = {
        format: "A4",
        orientation: "portrait",
        border: { top: "10mm", right: "10mm", bottom: "10mm", left: "10mm" }
        };
        pdf.create(renderedHtml, options).toFile("./pdfs/listadoMateriales.pdf", (err, result) => {
        if (err) {
            console.error("❌ Error al generar el PDF:", err);
            return res.status(500).json({ message: "Error al generar el PDF" });
        }
        const nombreArchivo = `Listado_Materiales_${departamento || "General"}.pdf`;
        res.download(result.filename, nombreArchivo);
        });
    } catch (error) {
        console.error("❌ Error en getListadodeMateriales:", error);
        res.status(500).json({ message: "Error interno del servidor", error: error.message });
    }
};

const getListadodeMaterialesExcel = async (req, res) => {
    try {
        const { departamento } = req.query;
        let query = `
        SELECT
            ic.id_item,
            ic.nombre_item,
            ic.codigo_unico,
            ic.estado,
            c.nombre_contenedor,
            dpto.nombre_departamento,
            muni.nombre_municipio,
            json_agg(
            DISTINCT jsonb_build_object(
                'id_material', m.id_material,
                'material', m.nombre_de_material,
                'cantidad', dd.cantidad_de_materiales_enviados_total,
                'estado', dd.estado_de_los_materiales,
                'retorno', m.retorno
            )
            ) FILTER (WHERE dd.id_despacho_detalle IS NOT NULL) AS materiales
        FROM logistica.tabla_item_contenedor ic
        JOIN logistica.tabla_contenedor c ON ic.id_contenedor = c.id_contenedor
        JOIN logistica.tabla_departamento dpto ON ic.id_departamento = dpto.id_departamento
        LEFT JOIN logistica.tabla_municipio muni ON ic.id_municipio = muni.id_municipio
        LEFT JOIN logistica.tabla_despacho_detalle dd ON ic.id_item = dd.id_item
        LEFT JOIN logistica.tabla_material m ON dd.id_material = m.id_material
        `;
        if (departamento) query += ` WHERE dpto.id_departamento = ${departamento} `;
        query += `
        GROUP BY ic.id_item, ic.nombre_item, ic.codigo_unico, ic.estado,
            c.nombre_contenedor, dpto.nombre_departamento, muni.nombre_municipio
        ORDER BY ic.id_item ASC
        `;
        const { rows } = await pool.query(query);
        const cajas = [], bolsas = [], cajasExtra = [], cajasCO = [], cajasJAG = [];
        for (const item of rows) {
        switch (item.nombre_contenedor) {
            case "CAJA": cajas.push({ ...item, bolsas: [] }); break;
            case "BOLSA": bolsas.push(item); break;
            case "CAJA_EXTRA": cajasExtra.push(item); break;
            case "CENTRO_OPERATIVO": cajasCO.push(item); break;
            case "CAJA_JEFE_AG": cajasJAG.push(item); break;
        }
        }
        for (const caja of cajas) {
        const base = caja.codigo_unico;
        caja.bolsas = bolsas.filter(b =>
            b.codigo_unico.startsWith(base) &&
            !b.codigo_unico.includes("_EX") &&
            !b.codigo_unico.includes("_CO") &&
            !b.codigo_unico.includes("_JAG")
        );
        caja.caja_extra = cajasExtra.find(c => c.codigo_unico === `${base}_EX`) || null;
        caja.caja_co = cajasCO.find(c => c.codigo_unico === `${base}_CO`) || null;
        caja.caja_jag = cajasJAG.find(c => c.codigo_unico === `${base}_JAG`) || null;
        }
        const workbook = new ExcelJS.Workbook();
        for (const caja of cajas) {
        const sheetName = caja.codigo_unico.substring(0, 30);
        const sheet = workbook.addWorksheet(sheetName);
        sheet.mergeCells("A1:E1");
        const title1 = sheet.getCell("A1");
        title1.value = "INSTITUTO NACIONAL DE ESTADÍSTICA - PROYECTO CENSO";
        title1.alignment = { horizontal: "center", vertical: "middle" };
        title1.font = { bold: true, size: 14, name: "Arial", color: { argb: "FFFFFFFF" } };
        title1.fill = {
        type: "pattern",
        pattern: "solid",
        fgColor: { argb: "FF2E7D32" }
        };
        sheet.mergeCells("A2:E2");
        const title2 = sheet.getCell("A2");
        title2.value = `LISTADO DE MATERIALES - ${caja.codigo_unico}`;
        title2.alignment = { horizontal: "center", vertical: "middle" };
        title2.font = { bold: true, size: 12, name: "Arial", color: { argb: "FF1B5E20" } };
        title2.fill = {
        type: "pattern",
        pattern: "solid",
        fgColor: { argb: "FFCCFFCC" } 
        };
        title2.border = {
        top: { style: "medium", color: { argb: "FF1B5E20" } },
        bottom: { style: "medium", color: { argb: "FF1B5E20" } }
        };
        sheet.mergeCells("A3:E3");
        const title3 = sheet.getCell("A3");
        title3.value = `Departamento: ${caja.nombre_departamento}   |   Estado: ${caja.estado}`;
        title3.alignment = { horizontal: "center", vertical: "middle" };
        title3.font = { bold: true, size: 11, name: "Arial", color: { argb: "FF000000" } };
        title3.fill = {
        type: "pattern",
        pattern: "solid",
        fgColor: { argb: "FFF2F2F2" }
        };
        title3.border = {
        bottom: { style: "thin", color: { argb: "FFAAAAAA" } }
        };
        sheet.addRow([]);
        const cajaTitleRow = sheet.addRow([`CAJA: ${caja.codigo_unico}`]);
        sheet.mergeCells(`A${cajaTitleRow.number}:E${cajaTitleRow.number}`);
        sheet.getCell(`A${cajaTitleRow.number}`).font = { bold: true, size: 10, name: "Arial" };
        sheet.getCell(`A${cajaTitleRow.number}`).alignment = { horizontal: "left" };
        const header = ["N°", "MATERIAL", "RETORNO", "ENVIO", "RECEPCIÓN"];
        const headerRow = sheet.addRow(header);
        headerRow.font = { bold: true, size: 10, name: "Arial" };
        headerRow.alignment = { horizontal: "center", vertical: "middle" };
        (caja.materiales || []).forEach((m, i) => {
        const r = sheet.addRow([
            i + 1,
            m.material,
            "",
            m.cantidad,
            ""
        ]);
        r.font = { bold: true, size: 10, name: "Arial" };
        r.getCell(1).alignment = { horizontal: "center", vertical: "middle" }; 
        r.getCell(4).alignment = { horizontal: "center", vertical: "middle" }; 
        });
        for (const [j, bolsa] of caja.bolsas.entries()) {
            sheet.addRow([]);
            const bolsaTitleRow = sheet.addRow([`BOLSA ${j + 1}: ${bolsa.codigo_unico}`]);
            sheet.mergeCells(`A${bolsaTitleRow.number}:E${bolsaTitleRow.number}`);
            sheet.getCell(`A${bolsaTitleRow.number}`).font = { bold: true, size: 10, name: "Arial", color: { argb: "FFB45F06" } };
            sheet.getCell(`A${bolsaTitleRow.number}`).alignment = { horizontal: "left" };
            const headerBolsa = sheet.addRow(header);
            headerBolsa.font = { bold: true, size: 10, name: "Arial" };
            headerBolsa.alignment = { horizontal: "center" };
            (bolsa.materiales || []).forEach((mb, k) => {
            const rr = sheet.addRow([
                k + 1,
                mb.material,
                "",
                mb.cantidad,
                ""
            ]);
            rr.font = { bold: true, size: 10, name: "Arial" };
            rr.getCell(1).alignment = { horizontal: "center", vertical: "middle" };
            rr.getCell(4).alignment = { horizontal: "center", vertical: "middle" };
            });
        }
        const tipos = [
            { key: "caja_extra", titulo: "CAJA EXTRA", color: "FF0070C0" },
            { key: "caja_co", titulo: "CENTRO OPERATIVO", color: "FFDFAE00" },
            { key: "caja_jag", titulo: "CAJA JAG", color: "FFFF0000" }
        ];
        for (const tipo of tipos) {
            if (caja[tipo.key]) {
                sheet.addRow([]);
                const tipoTitleRow = sheet.addRow([`${tipo.titulo}: ${caja[tipo.key].codigo_unico}`]);
                sheet.mergeCells(`A${tipoTitleRow.number}:E${tipoTitleRow.number}`);
                sheet.getCell(`A${tipoTitleRow.number}`).font = { bold: true, size: 10, name: "Arial", color: { argb: tipo.color } };
                sheet.getCell(`A${tipoTitleRow.number}`).alignment = { horizontal: "left" };
                const headerExtra = sheet.addRow(header);
                headerExtra.font = { bold: true, size: 10, name: "Arial" };
                headerExtra.alignment = { horizontal: "center" };
                (caja[tipo.key].materiales || []).forEach((m, idx) => {
                    const rr = sheet.addRow([
                        idx + 1,
                        m.material,
                        "",
                        m.cantidad,
                        ""
                    ]);
                    rr.font = { bold: true, size: 10, name: "Arial" };
                    rr.getCell(1).alignment = { horizontal: "center", vertical: "middle" }; 
                    rr.getCell(4).alignment = { horizontal: "center", vertical: "middle" }; 
                });
            }
        }
        sheet.columns = [
            { width: 6 },
            { width: 45 },
            { width: 13 },
            { width: 13 },
            { width: 13 }
        ];
        sheet.eachRow((row, rowNumber) => {
            row.height = 20; 
            row.eachCell(cell => {
                cell.border = {
                    top: { style: "medium" },
                    left: { style: "medium" },
                    bottom: { style: "medium" },
                    right: { style: "medium" }
                };
                cell.alignment = {
                    vertical: "middle",
                    horizontal: cell.col === 2 ? "left" : "center" 
                };
            });
        });
        }
        res.setHeader("Content-Type", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
        res.setHeader("Content-Disposition", `attachment; filename=Listado_Materiales_${departamento || "General"}.xlsx`);
        await workbook.xlsx.write(res);
        res.end();
    } catch (error) {
        console.error("❌ Error en getListadodeMaterialesExcel:", error);
        res.status(500).json({ message: "Error interno del servidor", error: error.message });
    }
};

const limpiezaMaterial = async (req, res) => {
    try {
        const { departamento } = req.query;
        let query = `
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
                    DISTINCT jsonb_build_object(
                        'id_material', m.id_material,
                        'material', m.nombre_de_material,
                        'cantidad', dd.cantidad_de_materiales_enviados_total,
                        'estado', dd.estado_de_los_materiales,
                        'retorno', dd.retorno,
                        'vacios', dd.vacios,
                        'llenos', dd.llenos,
                        'total', dd.total,
                        'faltantes', dd.faltantes
                    )
                ) FILTER (WHERE dd.id_despacho_detalle IS NOT NULL) AS materiales
            FROM logistica.tabla_item_contenedor ic
            JOIN logistica.tabla_contenedor c ON ic.id_contenedor = c.id_contenedor
            JOIN logistica.tabla_departamento dpto ON ic.id_departamento = dpto.id_departamento
            LEFT JOIN logistica.tabla_municipio muni ON ic.id_municipio = muni.id_municipio
            LEFT JOIN logistica.tabla_despacho_detalle dd ON ic.id_item = dd.id_item
            LEFT JOIN logistica.tabla_material m ON dd.id_material = m.id_material
        `;
        if (departamento) query += ` WHERE dpto.id_departamento = ${departamento} `;
        query += `
            GROUP BY ic.id_item, ic.nombre_item, ic.codigo_unico, ic.estado, ic.observacion,
            c.nombre_contenedor, dpto.nombre_departamento, muni.nombre_municipio
        ORDER BY ic.id_item ASC
        `;
        const logo1Base64 = convertirImagenesABase64(path.resolve(__dirname, "../../../PDF/img/LOGO_CENSO_1.png"));
        const logo2Base64 = convertirImagenesABase64(path.resolve(__dirname, "../../../PDF/img/LOGO_CENSO_2.jpeg"));
        const { rows } = await pool.query(query);
        const cajas = [], bolsas = [], cajasExtra = [], cajasCO = [], cajasJAG = [];
        for (const item of rows) {
        switch (item.nombre_contenedor) {
            case "CAJA": cajas.push({ ...item, bolsas: [] }); break;
            case "BOLSA": bolsas.push(item); break;
            case "CAJA_EXTRA": cajasExtra.push(item); break;
            case "CENTRO_OPERATIVO": cajasCO.push(item); break;
            case "CAJA_JEFE_AG": cajasJAG.push(item); break;
        }
        }
        for (const caja of cajas) {
            const base = caja.codigo_unico;
            caja.bolsas = bolsas.filter(b =>
                b.codigo_unico.startsWith(base) &&
                !b.codigo_unico.includes("_EX") &&
                !b.codigo_unico.includes("_CO") &&
                !b.codigo_unico.includes("_JAG")
            );
            caja.caja_extra = cajasExtra.find(c => c.codigo_unico === `${base}_EX`) || null;
            caja.caja_co = cajasCO.find(c => c.codigo_unico === `${base}_CO`) || null;
            caja.caja_jag = cajasJAG.find(c => c.codigo_unico === `${base}_JAG`) || null;
        }
        const workbook = new ExcelJS.Workbook();
            for (const caja of cajas) {
                const sheet = workbook.addWorksheet(caja.codigo_unico.substring(0, 30));
                sheet.addRow([]);
                const logo1Id = workbook.addImage({
                    base64: logo1Base64,
                    extension: 'png',
                });
                const logo2Id = workbook.addImage({
                    base64: logo2Base64,
                    extension: 'jpeg',
                });
                const titulos = [
                    { cell: "B3", value: "INSTITUTO NACIONAL DE ESTADÍSTICA - PROYECTO CENSO", font: { bold: true, size: 14, color: "FFFFFFFF" }, fill: "FFCCFFCC", border: ["top", "bottom"] },
                    { cell: "B4", value: `LISTADO DE MATERIALES - ${caja.codigo_unico}`, font: { bold: true, size: 14, color: "FF1B5E20" }, fill: "FFCCFFCC", border: ["top", "bottom"] },
                    { cell: "B5", value: `Departamento: ${caja.nombre_departamento} | Estado: ${caja.estado}`, font: { bold: true, size: 12 }, fill: "FFF2F2F2", border: ["bottom"] }
                ];
                for (const t of titulos) {
                    const rowNumber = parseInt(t.cell.substring(1));
                    sheet.mergeCells(`${t.cell}:H${rowNumber}`);
                    const cell = sheet.getCell(t.cell);
                    cell.value = t.value;
                    cell.alignment = { horizontal: "center", vertical: "middle", wrapText: true };
                    cell.font = { ...t.font, name: "Arial" };
                    if (t.fill) cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: t.fill } };
                    if (t.border) {
                        cell.border = {
                            top: t.border.includes("top") ? { style: "medium" } : { style: "thin" },
                            bottom: t.border.includes("bottom") ? { style: "medium" } : { style: "thin" },
                            left: { style: "medium" },
                            right: { style: "medium" }
                        };
                    }
                    sheet.getRow(rowNumber).height = 25;
                }
                sheet.addImage(logo1Id, {
                    tl: { col: 1, row: 2 }, 
                    ext: { width: 100, height: 90 }, 
                    editAs: 'oneCell'
                });
                sheet.addImage(logo2Id, {
                    tl: { col: 7, row: 2 }, 
                    ext: { width: 100, height: 90 },
                    editAs: 'oneCell'
                });
                sheet.addRow([]);
                const startBox = sheet.lastRow.number + 1;
                const headerCaja = ["", "MATERIAL", "CANTIDAD", "", "OBSERVACIÓN", "", "", ""];
                const headerRowCaja = sheet.addRow(headerCaja);
                headerRowCaja.font = { bold: true, size: 11, name: "Arial" };
                headerRowCaja.alignment = { horizontal: "center", vertical: "middle", indent: 1 };
                headerRowCaja.height = 20;
                sheet.mergeCells(`E${headerRowCaja.number}:H${headerRowCaja.number}`);
                for (let c = 2; c <= 8; c++) {
                    const cell = headerRowCaja.getCell(c);
                    cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFFFFAD6" } }; 
                    cell.border = {
                        top: { style: "medium" },
                        bottom: { style: "medium" },
                        left: c === 2 ? { style: "medium" } : { style: "thin" },
                        right: c === 8 ? { style: "medium" } : { style: "thin" }
                    };
                }
                let totalCantidad = 0;
                (caja.materiales || []).forEach(m => {
                    const row = sheet.addRow(["", m.material, m.cantidad, "", "", "", "", ""]);
                    totalCantidad += Number(m.cantidad || 0);
                    row.height = 22;
                    for (let c = 2; c <= 8; c++) {
                        const cell = row.getCell(c);
                        cell.font = { name: "Arial", size: 11, bold: true }; 
                        cell.alignment = { horizontal: c === 2 ? "left" : "center", vertical: "middle", indent: c === 2 ? 1 : 0 };
                        cell.border = {
                            top: { style: "thin" },
                            bottom: { style: "thin" },
                            left: c === 2 ? { style: "medium" } : { style: "thin" },
                            right: c === 8 ? { style: "medium" } : { style: "thin" }
                        };
                    }
                });
                const obsStartRow = headerRowCaja.number + 1;
                const obsEndRow = obsStartRow + Math.max(2, (caja.materiales || []).length - 1);
                sheet.mergeCells(`E${obsStartRow}:H${obsEndRow}`);
                const obsCell = sheet.getCell(`E${obsStartRow}`);
                obsCell.value = caja.observacion && caja.observacion.trim() !== "" 
                    ? caja.observacion  
                    : "Sin observación";
                obsCell.alignment = { horizontal: "center", vertical: "middle", wrapText: true };
                obsCell.font = { name: "Arial", size: 11, bold: true };
                obsCell.border = {
                    top: { style: "thin" },
                    bottom: { style: "thin" },
                    left: { style: "thin" },
                    right: { style: "medium" }
                };
                const totalRow = sheet.addRow(["", "TOTAL", totalCantidad, "", "", "", "", ""]);
                totalRow.height = 22;
                for (let c = 2; c <= 8; c++) {
                    const cell = totalRow.getCell(c);
                    cell.font = { bold: true, name: "Arial", size: 11, color: { argb: "FF000000" } };
                    cell.alignment = { horizontal: c === 2 ? "left" : "center", vertical: "middle", indent: c === 2 ? 1 : 0 };
                    cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFFFC8C8" } };
                    cell.border = {
                        top: { style: "medium" },
                        bottom: { style: "medium" },
                        left: c === 2 ? { style: "medium" } : { style: "thin" },
                        right: c === 8 ? { style: "medium" } : { style: "thin" }
                    };
                }
                const endBox = sheet.lastRow.number;
                for (let r = startBox; r <= endBox; r++) {
                    for (let c = 2; c <= 8; c++) {
                        const cell = sheet.getRow(r).getCell(c);
                        if (!cell.border) cell.border = {};
                        cell.border = {
                            top: r === startBox ? { style: "medium" } : { style: "thin" },
                            bottom: r === endBox ? { style: "medium" } : { style: "thin" },
                            left: c === 2 ? { style: "medium" } : { style: "thin" },
                            right: c === 8 ? { style: "medium" } : { style: "thin" }
                        };
                    }
                }
                sheet.addRow([]);
                    const contenedores = [
                        { items: caja.bolsas, titulo: "BOLSAS" },
                        { items: caja.caja_extra ? [caja.caja_extra] : [], titulo: "CAJA EXTRA" },
                        { items: caja.caja_co ? [caja.caja_co] : [], titulo: "CENTRO OPERATIVO" },
                        { items: caja.caja_jag ? [caja.caja_jag] : [], titulo: "CAJA JAG" }
                    ];
                    for (const cont of contenedores) {
                        for (const [idx, item] of cont.items.entries()) {
                            sheet.addRow([]);
                            const setBorders = (row, totalCols = 8, isTitle = false, isHeader = false) => {
                                for (let c = 2; c <= totalCols; c++) {
                                    const cell = row.getCell(c);
                                    cell.border = {
                                        top: isTitle || isHeader ? { style: "medium" } : { style: "thin" },
                                        bottom: isTitle || isHeader ? { style: "medium" } : { style: "thin" },
                                        left: c === 2 ? { style: "medium" } : { style: "thin" },
                                        right: c === totalCols ? { style: "medium" } : { style: "thin" }
                                    };
                                }
                            };
                            const titleRow = sheet.addRow(["", `${cont.titulo} ${idx + 1}: ${item.codigo_unico}`, "", "", "", "", "", ""]);
                            sheet.mergeCells(`B${titleRow.number}:H${titleRow.number}`);
                            titleRow.font = { bold: true, size: 12, name: "Arial", color: { argb: "FF000000" } };
                            titleRow.alignment = { horizontal: "left", vertical: "middle", indent: 1 };
                            titleRow.height = 20;
                            for (let c = 2; c <= 8; c++) {
                                const cell = titleRow.getCell(c);
                                cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFFFF7E0" } };
                                setBorders(titleRow, 8, true);
                                cell.alignment = { horizontal: "center", vertical: "middle", wrapText: true };
                            }
                            const header = ["", "MATERIAL", "ENVIADO", "RETORNO", "VACÍOS", "LLENOS", "TOTAL ENTREGADO", "FALTANTES / SOBRANTES", ""];
                            const headerRow = sheet.addRow(header);
                            headerRow.font = { bold: true, size: 11, name: "Arial", color: { argb: "FF000000" } };
                            headerRow.alignment = { horizontal: "center", vertical: "middle", wrapText: true };
                            headerRow.height = 40;
                            for (let c = 2; c <= 8; c++) {
                                const color = c === 7 ? "FFDFF2E4" : "FFFFFAD6"; 
                                headerRow.getCell(c).fill = { type: "pattern", pattern: "solid", fgColor: { argb: color } };
                            }
                            setBorders(headerRow, 8, false, true);
                            (item.materiales || []).forEach(m => {
                                const row = sheet.addRow([
                                    "",
                                    m.material,
                                    m.cantidad || 0,
                                    m.retorno || 0,
                                    m.vacios || 0,
                                    m.llenos || 0,
                                    m.total || 0,
                                    m.faltantes || 0,
                                    ""
                                ]);
                                row.height = 18;
                                for (let c = 2; c <= 8; c++) {
                                    const cell = row.getCell(c);
                                    cell.font = { name: "Arial", size: 11, color: { argb: "FF000000" }, bold: true };
                                    cell.alignment = { horizontal: c === 2 ? "left" : "center", vertical: "middle", indent: c === 2 ? 1 : 0 };
                                    if (c === 7) {
                                        cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFDFF2E4" } };
                                    }
                                    setBorders(row);
                                }
                            });
                            sheet.addRow([]);
                        }
                    }
                    sheet.addRow([]);
                    sheet.addRow([]);
                    sheet.addRow([]);
                    sheet.addRow([]);
                    sheet.addRow([]);
                    sheet.addRow([]);
                    const firmaRow = sheet.addRow(["", "", "", "", "", "", "", "", ""]);
                    firmaRow.height = 18;
                    firmaRow.getCell(2).value = "ENTREGUE CONFORME";
                    firmaRow.getCell(2).alignment = { horizontal: "center", vertical: "bottom", wrapText: true }; 
                    firmaRow.getCell(2).border = { top: { style: "medium" } }; 
                    firmaRow.getCell(2).font = { bold: true, size: 11, name: "Arial" };
                    sheet.mergeCells(`F${firmaRow.number}:H${firmaRow.number}`);
                    firmaRow.getCell(6).value = "RECIBI CONFORME";
                    firmaRow.getCell(6).alignment = { horizontal: "center", vertical: "bottom", wrapText: true }; 
                    firmaRow.getCell(6).border = { top: { style: "medium" } }; 
                    firmaRow.getCell(6).font = { bold: true, size: 11, name: "Arial" };
                    sheet.columns = [
                    { width: 6 }, { width: 50 }, { width: 15 }, { width: 15 },
                    { width: 15 }, { width: 15 }, { width: 15 }, { width: 15 }, { width: 6 }
                ];
                sheet.eachRow(r => { if (!r.height) r.height = 18; });
            }
        res.setHeader("Content-Type", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
        res.setHeader("Content-Disposition", `attachment; filename=Listado_Materiales_${departamento || "General"}.xlsx`);
        await workbook.xlsx.write(res);
        res.end();
    } catch (error) {
        console.error("❌ Error en Limpieza de material:", error);
        res.status(500).json({ message: "Error interno del servidor", error: error.message });
    }
};

module.exports = {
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
};
