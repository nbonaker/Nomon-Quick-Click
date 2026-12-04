<?php
    $query = $_SERVER['QUERY_STRING'] ?? '';
    header('Location: html/oneclick.html' . ($query === '' ? '' : '?' . $query));
    exit;
